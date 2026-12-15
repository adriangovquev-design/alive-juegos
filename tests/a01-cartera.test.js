const assert = require('node:assert/strict');
const test = require('node:test');
test('A01 · la cola de cartera reutiliza una petición pendiente solo para la misma persona', async () => {
  const {Cartera} = await import('../alive/cartera.mjs');
  const datos = new Map();
  const storage = {
    list: async () => datos,
    put: async (k,v) => datos.set(k,v)
  };
  const cartera = new Cartera({storage});
  const pedir = async (usuario,cantidad) => {
    const req = new Request('http://localhost/', {method:'POST',
      body:JSON.stringify({op:'pedir',usuario,cantidad,motivo:'prueba sintética'})});
    return (await (await cartera.fetch(req)).json()).peticion;
  };
  // servidor.js serializa las llamadas antes de entrar en Cartera.
  const a = await pedir('uno',100);
  assert.equal((await pedir('uno',100)).id,a.id);
  assert.notEqual((await pedir('dos',100)).id,a.id);
  assert.notEqual((await pedir('uno',101)).id,a.id);
  assert.equal(datos.size,3);
});
