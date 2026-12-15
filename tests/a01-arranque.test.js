const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');

test('A01 · si el servidor no arranca, falla con la causa antes de abrir clientes',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'a01-inicio-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.writeFileSync(path.join(dir,'server.js'),"console.error('EADDRINUSE dato-sintetico'); process.exit(1);");
  const env={...process.env};
  delete env.NODE_TEST_CONTEXT;
  const r=spawnSync(process.execPath,[path.join(__dirname,'a01-privada.test.js')],
    {cwd:dir,env,timeout:14000,encoding:'utf8'});
  assert.ifError(r.error);
  assert.equal(r.status,1);
  const salida=r.stdout+r.stderr;
  assert.match(salida,/Servidor A01 terminó antes de escuchar.*EADDRINUSE/);
  assert.doesNotMatch(salida,/dato-sintetico|Cannot read properties/);
});
