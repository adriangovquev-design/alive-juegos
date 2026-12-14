const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = p => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');
const evaluar = (p, ctx) => vm.runInNewContext(read(p), ctx, { timeout: 1000 });
const marcadores = s => (s.match(/%[sdif]|\{\{?[^{}]+\}\}?/g) || []);

test('es-ES por defecto para español y respeta elección guardada', () => {
  function locale(saved, language) {
    const ctx = { window: {}, localStorage: { getItem: () => saved }, navigator: { language },
                  document: { documentElement: {} } };
    for (const p of ['zh.js', 'en.js', 'es.js', 'catalog-en.js', 'catalog-es.js'])
      evaluar('public/js/lang/' + p, ctx);
    return ctx;
  }
  const es = locale(null, 'es-ES');
  assert.equal(es.window.__ACTIVE_LANG, 'es');
  assert.equal(es.document.documentElement.lang, 'es');
  assert.equal(locale('en', 'es-ES').window.__ACTIVE_LANG, 'en');
  assert.equal(locale(null, 'en-GB').window.__ACTIVE_LANG, 'es'); // A'LIVE: español por defecto aunque el móvil esté en otro idioma
  assert.equal(locale('zh', 'es-ES').window.__ACTIVE_LANG, 'zh');
  const paquetes = es.window.__LANG;
  assert.deepEqual(Object.keys(paquetes.es).sort(), Object.keys(paquetes.en).sort());
  assert.deepEqual(Object.keys(paquetes.es.catalog).sort(), Object.keys(paquetes.en.catalog).sort());
  for (const [k,v] of Object.entries(paquetes.en)) {
    if (typeof v === 'string') assert.deepEqual(marcadores(paquetes.es[k]), marcadores(v), k);
  }
  assert.equal(paquetes.es.create_room, 'Crear sala');
  for (const [k,n] of Object.entries({uno:'Cartas de colores',monopoly:'Juego de propiedades',
    rummikub:'Rummy de fichas','exploding-kittens':'Gatitos explosivos',flightchess:'Parchís',battleship:'Hundir la flota'}))
    assert.equal(paquetes.es.catalog[k].name, n);
});

test('la traducción del servidor conserva claves y marcadores', () => {
  const en = require('../lang/server-en');
  const es = require('../lang/server-es');
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
  for (const k of Object.keys(en)) assert.deepEqual(marcadores(es[k]), marcadores(en[k]), k);
  assert.match(es.room_not_found, /sala/);
});

test('los tutoriales en español conservan juegos, secciones y campos', () => {
  const ctx = { window: {} };
  const texto = read('public/js/tutorials.js').split('  function getTutorials()')[0];
  vm.runInNewContext(texto + 'window.datos = [TUTORIALS_EN,TUTORIALS_ES];})();', ctx, { timeout: 1000 });
  const [en, es] = ctx.window.datos;
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
  for (const k of Object.keys(en)) {
    assert.equal(es[k].sections.length, en[k].sections.length, k);
    for (const {h,p} of es[k].sections) assert(h.trim() && p.trim(), k);
  }
});
