// A'LIVE · Guardado durable en variables del propio servicio de Render (sin cuentas ni servicios nuevos).
// Revisión ChatGPT 14-dic 13:58 (R5/P2): instantánea A/B + índice atómico, suma de control, generación creciente,
// un solo escritor (se comprueba la generación antes de escribir), y el éxito solo se da cuando el índice está guardado.
// - Variables: <P>_A_0..n y <P>_B_0..n (≤ 90.000 caracteres cada una: Linux no arranca un proceso con una variable de
//   entorno de más de 128 KB) y el índice <P>_MAN = {cur:{slot,n,sha,gen,len}, prev:{…}}.
// - Leer: índice → trozos del hueco actual → suma de control; si falla, el hueco anterior. Error de red o de Render
//   (no un 404 limpio) → excepción: quien lo use NO debe arrancar en blanco (fallo cerrado).
// - Escribir: se escribe el hueco libre, después el índice. Si algo falla → excepción y el índice sigue en la copia buena.
'use strict';
const zlib = require('zlib');
const crypto = require('crypto');
const TROZO = 90000;

function almacenRender(prefijo, { maxTrozos = 2, legado = null } = {}) {
  const base = `https://api.render.com/v1/services/${process.env.CARTERA_RENDER_SERVICIO}/env-vars/`;
  const cab = { authorization: 'Bearer ' + process.env.CARTERA_RENDER_CLAVE, 'content-type': 'application/json' };
  let man = null; // índice conocido (el último que hemos leído o escrito)
  const espera = ms => new Promise(r => setTimeout(r, ms));
  async function pedir(nombre, metodo = 'GET', valor) {
    let ultimo;
    for (let i = 0; i < 4; i++) {
      try {
        const r = await fetch(base + nombre, { method: metodo, headers: cab, body: valor === undefined ? undefined : JSON.stringify({ value: valor }), signal: AbortSignal.timeout(15000) });
        if (r.status === 404) return null;
        if (r.ok) return metodo === 'GET' ? ((await r.json()).value || '') : true;
        ultimo = new Error(nombre + ' HTTP ' + r.status);
        if (r.status < 500 && r.status !== 429) break;
      } catch (e) { ultimo = e; }
      await espera(800 * 2 ** i);
    }
    throw ultimo || new Error('Render sin respuesta');
  }
  const sha = s => crypto.createHash('sha256').update(s).digest('hex');
  async function leerHueco(h) {
    if (!h) return null;
    let v = '';
    for (let k = 0; k < h.n; k++) { const t = await pedir(`${prefijo}_${h.slot}_${k}`); if (t === null) return null; v += t; }
    if (v.length !== h.len || sha(v) !== h.sha) return null;
    return JSON.parse(zlib.gunzipSync(Buffer.from(v, 'base64')).toString());
  }
  return {
    // Devuelve {datos, origen}. Lanza si no se puede saber con seguridad qué hay guardado.
    async leer() {
      const crudo = await pedir(prefijo + '_MAN');
      if (crudo === null) { // no hay índice: puede ser la primera vez o datos del formato anterior
        if (legado) { const v = await pedir(legado); if (v) { man = { cur: null, prev: null, gen: 0 }; return { datos: JSON.parse(zlib.gunzipSync(Buffer.from(v, 'base64')).toString()), origen: 'legado' }; } }
        man = { cur: null, prev: null, gen: 0 }; return { datos: null, origen: 'vacio' };
      }
      const m = JSON.parse(crudo);
      let d = await leerHueco(m.cur), origen = 'actual';
      if (d === null) { d = await leerHueco(m.prev); origen = 'anterior'; }
      if (d === null) throw new Error(prefijo + ': ninguna copia íntegra (no se arranca en blanco)');
      man = m; return { datos: d, origen };
    },
    tamano(obj) { return zlib.gzipSync(JSON.stringify(obj)).toString('base64').length; },
    max: () => TROZO * maxTrozos,
    // Guarda y solo vuelve cuando está guardado de verdad. Lanza si no cabe, si otro escritor cambió el índice o si Render falla.
    async guardar(obj) {
      if (!man) throw new Error(prefijo + ': no se leyó antes de guardar');
      const v = zlib.gzipSync(JSON.stringify(obj)).toString('base64');
      if (v.length > TROZO * maxTrozos) throw Object.assign(new Error(prefijo + ': demasiado grande'), { grande: true });
      const ahora = await pedir(prefijo + '_MAN'); // valla: nadie más ha escrito desde nuestra última lectura o escritura
      const genAhora = ahora === null ? 0 : (JSON.parse(ahora).gen || 0);
      if (genAhora !== (man.gen || 0)) throw Object.assign(new Error(prefijo + ': otro proceso ha escrito (generación ' + genAhora + ' ≠ ' + man.gen + ')'), { valla: true });
      const slot = man.cur && man.cur.slot === 'A' ? 'B' : 'A';
      const trozos = []; for (let k = 0; k < v.length; k += TROZO) trozos.push(v.slice(k, k + TROZO));
      for (let k = 0; k < trozos.length; k++) await pedir(`${prefijo}_${slot}_${k}`, 'PUT', trozos[k]);
      const nuevo = { cur: { slot, n: trozos.length, sha: sha(v), len: v.length, en: Date.now() }, prev: man.cur, gen: (man.gen || 0) + 1 };
      await pedir(prefijo + '_MAN', 'PUT', JSON.stringify(nuevo));
      const viejoN = man.prev && man.prev.slot === slot ? man.prev.n : 0;
      man = nuevo;
      for (let k = trozos.length; k < viejoN; k++) pedir(`${prefijo}_${slot}_${k}`, 'DELETE').catch(() => {}); // sobrantes del hueco (no afectan a la copia buena)
      return nuevo.gen;
    },
    async borrarLegado() { if (legado) await pedir(legado, 'DELETE').catch(() => {}); },
  };
}

// Archivo local (pruebas y uso sin Render): escritura atómica con renombrado.
function almacenArchivo(archivo) {
  const fs = require('fs'), path = require('path');
  return {
    async leer() { try { return { datos: JSON.parse(fs.readFileSync(archivo, 'utf8')), origen: 'archivo' }; } catch (e) { if (e.code === 'ENOENT') return { datos: null, origen: 'vacio' }; throw e; } },
    tamano: obj => JSON.stringify(obj).length, max: () => 50e6,
    async guardar(obj) { fs.mkdirSync(path.dirname(archivo), { recursive: true }); const t = archivo + '.tmp'; const fd = fs.openSync(t, 'w'); fs.writeSync(fd, JSON.stringify(obj)); fs.fsyncSync(fd); fs.closeSync(fd); fs.renameSync(t, archivo); return 1; },
    async borrarLegado() {},
  };
}
const enRender = () => !!(process.env.CARTERA_RENDER_CLAVE && process.env.CARTERA_RENDER_SERVICIO);
module.exports = { almacenRender, almacenArchivo, enRender };
