// A'LIVE · Carreras (Open Grid, de Konstantinos Chatzistavrou y colaboradores: código Apache-2.0,
// coches/ciudades CC BY-NC 4.0, uso privado y sin ánimo de lucro, con crédito). Compilación propia con 3 cambios:
// sala privada fija (?sala=), dirección girando el móvil por defecto y +25 % de resolución inicial.
// Aquí solo va el código (≈13 MB). Lo pesado (coches, ciudades, texturas) se pide a open-grid.racing,
// que lo sirve con CORS abierto; así el repo y Render siguen ligeros.
'use strict';
const path = require('path');
const ORIGEN = 'https://open-grid.racing';
function montarCarreras(app, express) {
  const dir = path.join(__dirname, 'carreras');
  app.get('/carreras', (req, res, next) => req.originalUrl.startsWith('/carreras/') ? next() : res.redirect(301, '/carreras/' + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '')));
  app.use('/carreras', (req, res, next) => {
    // Aislamiento que pide el juego (WebGPU + hilo de físicas)
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    next();
  }, express.static(dir, {
    setHeaders: (res, f) => res.setHeader('Cache-Control', /[\\/]assets[\\/].+-[\w-]{8}\.(js|css|wasm)$/.test(f) ? 'public, max-age=31536000, immutable' : 'no-cache'),
  }), (req, res) => {
    // Lo que no está aquí (modelos 3D, ciudades…) sale de la web original del juego
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
    if (!/^\/[\w\-./%]*$/.test(req.path) || req.path.includes('..')) return res.status(400).end();
    res.redirect(302, ORIGEN + req.path);
  });
}
module.exports = { montarCarreras };
