// A'LIVE · Guardado durable en variables del propio servicio de Render (sin cuentas ni servicios nuevos).
// Revisión ChatGPT 14-dic 14:44 (P2), sobre la de 13:58:
// - Un solo escritor DEMOSTRADO con un permiso (variable ALIVE_DUENO): quien escribe lo tiene, lo renueva cada 20 s y
//   caduca a los 60 s. Un proceso nuevo (despliegue) espera a que el anterior lo suelte (al apagarse) o caduque, lo toma,
//   espera MARGEN (> lo que dura una petición) y comprueba que sigue siendo suyo antes de leer nada. Cada guardado
//   comprueba antes del índice que el permiso es suyo y le quedan > 20 s. Render no ofrece escritura condicional (CAS):
//   la exclusión se apoya en el permiso y en que los relojes de Render no se desvían decenas de segundos.
// - PUT: solo cuenta como hecho con respuesta 2xx que devuelve el mismo valor; un 404 en PUT es un fallo, no «ausente».
// - Si se pierde la respuesta del PUT del índice: se relee y se reconcilia (generación + suma + id de operación).
//   Si el índice es el nuevo → hecho; si es el anterior → no hecho; cualquier otra cosa o sin poder leer → INCIERTO
//   (error con incierto=true: quien lo use se cierra; nunca dice «no se ha hecho nada»).
// - Leer: si la copia actual está rota y solo vale la anterior, NO se opera con ella (error con recuperar=true) salvo
//   recuperación explícita (variable ALIVE_RECUPERAR con el prefijo); entonces se escribe en el hueco roto, nunca sobre
//   la copia buena.
// - Sin índice pero con huecos escritos → error (no se arranca en blanco).
// - En producción (Render) sin credenciales → error de configuración; nunca se cae a un archivo efímero.
'use strict';
const zlib = require('zlib');
const crypto = require('crypto');
const TROZO = 90000;
const espera = ms => new Promise(r => setTimeout(r, ms));
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
// Tiempos (ms). Las pruebas los acortan; MARGEN y RESERVA deben ser mayores que lo que dura una petición.
const T = { vida: 60000, renovar: 20000, margen: 20000, reserva: 20000, esperaMax: 150000, peticion: 15000, sondeo: 3000, reintento: 800 };

function clienteRender() {
  const base = `https://api.render.com/v1/services/${process.env.CARTERA_RENDER_SERVICIO}/env-vars/`;
  const cab = { authorization: 'Bearer ' + process.env.CARTERA_RENDER_CLAVE, 'content-type': 'application/json' };
  // GET → texto o null (solo con 404 limpio). PUT → true solo con 2xx y el mismo valor de vuelta. DELETE → true (404 vale).
  async function pedir(nombre, metodo = 'GET', valor, seguir = null) {
    let ultimo;
    for (let i = 0; i < 4; i++) {
      if (seguir && !seguir()) { ultimo = ultimo || new Error(nombre + ': sin permiso para reintentar'); break; }
      try {
        const r = await fetch(base + nombre, { method: metodo, headers: cab, body: valor === undefined ? undefined : JSON.stringify({ value: valor }), signal: AbortSignal.timeout(T.peticion) });
        if (r.status === 404 && metodo === 'GET') return null;
        if (r.status === 404 && metodo === 'DELETE') return true;
        if (r.ok) {
          if (metodo === 'DELETE') return true;
          const j = await r.json().catch(() => null);
          if (!j || typeof j.value !== 'string') throw Object.assign(new Error(nombre + ': respuesta sin valor'), { protocolo: true });
          if (metodo === 'GET') return j.value;
          if (j.value !== valor) throw Object.assign(new Error(nombre + ': el valor devuelto no coincide'), { protocolo: true });
          return true;
        }
        ultimo = new Error(nombre + ' ' + metodo + ' HTTP ' + r.status);
        if (r.status < 500 && r.status !== 429) break; // 4xx (incluido 404 en PUT): no se reintenta, es un fallo
      } catch (e) { ultimo = e; if (e.protocolo) break; }
      await espera(T.reintento * 2 ** i);
    }
    throw ultimo || new Error('Render sin respuesta');
  }
  return { pedir };
}

// ---------- Permiso de escritor único (uno por proceso, compartido por la cartera y el registro) ----------
let duenoGlobal = null;
function crearDueno(cli, nombre = 'ALIVE_DUENO') {
  const id = crypto.randomUUID();
  let hasta = 0, perdido = null, temporizador = null, soltado = false, tomado = null;
  const leerD = async () => { const v = await cli.pedir(nombre); try { return v ? JSON.parse(v) : null; } catch { return null; } };
  async function renovar() {
    if (soltado || perdido) return;
    if (Date.now() > hasta) { perdido = 'el permiso caducó sin renovar (otro proceso puede tenerlo)'; console.error('[dueno]', perdido); return; } // nunca se «resucita» un permiso caducado
    try {
      const d = await leerD();
      if (!d || d.id !== id) { perdido = 'otro proceso tiene el permiso de escritura'; console.error('[dueno]', perdido); return; }
      const nuevo = { id, hasta: Date.now() + T.vida, en: Date.now() };
      await cli.pedir(nombre, 'PUT', JSON.stringify(nuevo)); hasta = nuevo.hasta;
    } catch (e) { console.error('[dueno] no se pudo renovar:', e.message); } // si sigue fallando, caduca solo y se dejan de admitir escrituras
  }
  async function tomarYa() {
    const inicio = Date.now();
    for (;;) {
      const d = await leerD();
      const libre = !d || d.id === id || d.liberado || Date.now() > (d.hasta || 0) + T.margen;
      if (libre) {
        const nuevo = { id, hasta: Date.now() + T.vida, en: Date.now() };
        await cli.pedir(nombre, 'PUT', JSON.stringify(nuevo));
        await espera(T.margen); // cualquier otro que leyó «libre» antes ya ha escrito: lo veremos al releer
        const r = await leerD();
        if (r && r.id === id) { hasta = nuevo.hasta; temporizador = setInterval(renovar, T.renovar); temporizador.unref && temporizador.unref(); return; }
      }
      if (Date.now() - inicio > T.esperaMax) throw new Error('no se pudo tomar el permiso de escritura (otro proceso lo tiene)');
      await espera(T.sondeo);
    }
  }
  return {
    id,
    tomar() { if (!tomado) { tomado = tomarYa(); tomado.catch(() => { tomado = null; }); } return tomado; },
    // Se puede empezar un paso que debe terminar antes de que caduque el permiso.
    vigente() { return !perdido && !soltado && Date.now() < hasta - T.reserva; },
    motivo() { return perdido || (soltado ? 'permiso soltado (apagado)' : 'permiso caducado'); },
    async soltar() {
      if (soltado) return; soltado = true; if (temporizador) clearInterval(temporizador);
      try { const d = await leerD(); if (d && d.id === id) await cli.pedir(nombre, 'PUT', JSON.stringify({ id, hasta: Date.now(), liberado: true })); } catch (e) { console.error('[dueno] no se pudo soltar (caducará solo):', e.message); }
    },
    _parar() { soltado = true; if (temporizador) clearInterval(temporizador); }, // pruebas: «muere» sin soltar
  };
}
function dueno(cli) { if (!duenoGlobal) duenoGlobal = crearDueno(cli); return duenoGlobal; }

function almacenRender(prefijo, { maxTrozos = 2, legado = null, cli = clienteRender(), permiso = null } = {}) {
  const pedir = cli.pedir;
  const permisoDe = () => permiso || dueno(cli);
  let man = null;   // índice confirmado
  let bueno = null; // hueco con la última copia íntegra (normalmente man.cur)
  async function leerHueco(h) {
    if (!h) return null;
    let v = '';
    for (let k = 0; k < h.n; k++) { const t = await pedir(`${prefijo}_${h.slot}_${k}`); if (t === null) return null; v += t; }
    if (v.length !== h.len || sha(v) !== h.sha) return null;
    try { return JSON.parse(zlib.gunzipSync(Buffer.from(v, 'base64')).toString()); } catch { return null; }
  }
  const leerMan = async () => { const c = await pedir(prefijo + '_MAN'); if (c === null) return null; return JSON.parse(c); };
  const mismoMan = (a, b) => !!a && !!b && a.gen === b.gen && a.op === b.op && JSON.stringify(a.cur) === JSON.stringify(b.cur);
  return {
    // {datos, origen}. Lanza si no se puede saber con seguridad qué hay guardado.
    async leer() {
      await permisoDe().tomar(); // primero el permiso: así se lee lo último que escribió el proceso anterior
      const m = await leerMan();
      if (m === null) {
        if (legado) { const v = await pedir(legado); if (v) { man = { cur: null, prev: null, gen: 0 }; bueno = null; return { datos: JSON.parse(zlib.gunzipSync(Buffer.from(v, 'base64')).toString()), origen: 'legado' }; } }
        for (const s of ['A', 'B']) if (await pedir(`${prefijo}_${s}_0`) !== null) throw new Error(prefijo + ': falta el índice pero hay copias guardadas (no se arranca en blanco)');
        man = { cur: null, prev: null, gen: 0 }; bueno = null; return { datos: null, origen: 'vacio' };
      }
      if (!m.cur && !m.prev && m.gen === 0) { man = m; bueno = null; return { datos: null, origen: 'vacio' }; } // índice inicial: nunca se confirmó nada
      const d = await leerHueco(m.cur);
      if (d !== null) { man = m; bueno = m.cur; return { datos: d, origen: 'actual' }; }
      const p = await leerHueco(m.prev);
      if (p === null) throw new Error(prefijo + ': ninguna copia íntegra (no se arranca en blanco)');
      const ok = String(process.env.ALIVE_RECUPERAR || '').split(',').map(x => x.trim()).includes(prefijo);
      if (!ok) throw Object.assign(new Error(prefijo + ': la copia actual está rota; solo vale la anterior. No se opera con datos viejos: recuperar a mano (ALIVE_RECUPERAR=' + prefijo + ')'), { recuperar: true });
      man = m; bueno = m.prev; return { datos: p, origen: 'anterior_recuperada' };
    },
    tamano(obj) { return zlib.gzipSync(JSON.stringify(obj)).toString('base64').length; },
    max: () => TROZO * maxTrozos,
    // Solo vuelve cuando está guardado. Errores: grande, valla (otro escritor o sin permiso), incierto, noHecho/fallo de Render.
    async guardar(obj) {
      if (!man) throw new Error(prefijo + ': no se leyó antes de guardar');
      const P = permisoDe();
      if (!P.vigente()) throw Object.assign(new Error(prefijo + ': sin permiso de escritura (' + P.motivo() + ')'), { valla: true });
      const v = zlib.gzipSync(JSON.stringify(obj)).toString('base64');
      if (v.length > TROZO * maxTrozos) throw Object.assign(new Error(prefijo + ': demasiado grande'), { grande: true });
      const ahora = await leerMan();
      const inicial = x => !!x && x.gen === 0 && !x.cur && !x.prev;
      if (inicial(ahora) && inicial(man)) man = ahora; // un índice inicial que dejamos nosotros (o cuya respuesta se perdió)
      else if (!(ahora === null ? man.gen === 0 && !man.cur : mismoMan(ahora, man))) throw Object.assign(new Error(prefijo + ': el índice ha cambiado desde nuestra última lectura (otro escritor)'), { valla: true });
      if (ahora === null) { // primera escritura: índice inicial (gen 0) ANTES de los trozos, para que un fallo no deje trozos huérfanos sin índice
        const ini = { cur: null, prev: null, gen: 0, op: 'inicio-' + crypto.randomUUID(), por: P.id };
        try { await pedir(prefijo + '_MAN', 'PUT', JSON.stringify(ini)); } catch (e) { throw Object.assign(new Error(prefijo + ': índice inicial no guardado (' + e.message + ')'), { noHecho: true }); }
        man = ini;
      }
      const slot = bueno && bueno.slot === 'A' ? 'B' : 'A'; // nunca sobre la copia buena
      const trozos = []; for (let k = 0; k < v.length; k += TROZO) trozos.push(v.slice(k, k + TROZO));
      for (let k = 0; k < trozos.length; k++) await pedir(`${prefijo}_${slot}_${k}`, 'PUT', trozos[k]);
      const nuevo = { cur: { slot, n: trozos.length, sha: sha(v), len: v.length, en: Date.now() }, prev: bueno, gen: (man.gen || 0) + 1, op: crypto.randomUUID(), por: P.id };
      if (!P.vigente()) throw Object.assign(new Error(prefijo + ': el permiso caduca antes de confirmar (no se ha tocado el índice)'), { valla: true });
      try { await pedir(prefijo + '_MAN', 'PUT', JSON.stringify(nuevo), () => P.vigente()); } // cada intento empieza con > RESERVA de permiso
      catch (e) { // respuesta perdida o error: reconciliar con lo que hay de verdad
        let real; try { real = await leerMan(); } catch (e2) { throw Object.assign(new Error(prefijo + ': guardado INCIERTO (no se puede leer el índice): ' + e.message), { incierto: true }); }
        if (mismoMan(real, nuevo)) { /* se aplicó: sigue como hecho */ }
        else if (mismoMan(real, man)) throw Object.assign(new Error(prefijo + ': índice no guardado (' + e.message + ')'), { noHecho: true });
        else throw Object.assign(new Error(prefijo + ': guardado INCIERTO (índice inesperado)'), { incierto: true });
      }
      const viejoN = man.cur && man.cur.slot === slot ? man.cur.n : (man.prev && man.prev.slot === slot ? man.prev.n : 0);
      man = nuevo; bueno = nuevo.cur;
      for (let k = trozos.length; k < viejoN; k++) pedir(`${prefijo}_${slot}_${k}`, 'DELETE').catch(() => {}); // sobrantes de este hueco
      return nuevo.gen;
    },
    async borrarLegado() { if (legado) await pedir(legado, 'DELETE').catch(() => {}); },
    soltar: () => permisoDe().soltar(),
  };
}

// Archivo local (pruebas y uso sin Render): escritura atómica con renombrado.
function almacenArchivo(archivo) {
  const fs = require('fs'), path = require('path');
  return {
    async leer() { try { return { datos: JSON.parse(fs.readFileSync(archivo, 'utf8')), origen: 'archivo' }; } catch (e) { if (e.code === 'ENOENT') return { datos: null, origen: 'vacio' }; throw e; } },
    tamano: obj => JSON.stringify(obj).length, max: () => 50e6,
    async guardar(obj) { fs.mkdirSync(path.dirname(archivo), { recursive: true }); const t = archivo + '.tmp'; const fd = fs.openSync(t, 'w'); fs.writeSync(fd, JSON.stringify(obj)); fs.fsyncSync(fd); fs.closeSync(fd); fs.renameSync(t, archivo); return 1; },
    async borrarLegado() {}, async soltar() {},
  };
}
// 'render' con credenciales; en producción sin ellas → error (nunca archivo efímero); en local → 'archivo'.
function modo() {
  if (process.env.CARTERA_RENDER_CLAVE && process.env.CARTERA_RENDER_SERVICIO) return 'render';
  if (process.env.RENDER || process.env.NODE_ENV === 'production') throw new Error('faltan CARTERA_RENDER_CLAVE o CARTERA_RENDER_SERVICIO en producción (no se usa un archivo efímero)');
  return 'archivo';
}
module.exports = { almacenRender, almacenArchivo, modo, clienteRender, crearDueno, T, _reiniciarDueno: () => { duenoGlobal = null; } };
