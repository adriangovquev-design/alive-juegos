const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

// Aislar el receptor real de los componentes gráficos. No iniciar conexiones.
const codigo=fs.readFileSync(path.resolve(__dirname,'../alive/poquer/online.js'),'utf8');
const inicio=codigo.indexOf('function recibir(d) {');
const fin=codigo.indexOf('\n}',inicio);
assert.ok(inicio>=0 && fin>inicio);
for(const pendiente of [true,false]){
  test('A01 · salida de mesa con abono '+(pendiente?'pendiente':'confirmado'),()=>{
    const avisos=[], eventos=[];
    const entorno={
      CLAVE:'sala-prueba',localStorage:{removeItem:k=>eventos.push(k)},
      sala:{},est:{},manoActual:1,salir:false,ws:{close:()=>eventos.push('cierre')},
      aviso:s=>avisos.push(s),yuan:n=>n+' ¥',pintarLobby:()=>eventos.push('lobby'),
      setTimeout:()=>{},mensaje:pendiente?{type:'cash_pendiente'}:{type:'cash_cobrado',importe:800}
    };
    vm.runInNewContext(codigo.slice(inicio,fin+2)+'\nrecibir(mensaje)',entorno,{timeout:1000});
    assert.deepEqual(eventos,['sala-prueba','cierre','lobby']);
    assert.equal(entorno.salir,true);
    assert.equal(entorno.sala,null);
    assert.equal(entorno.ws,null);
    assert.equal(avisos.length,1);
    assert.match(avisos[0],pendiente?/sin confirmar/:/800 ¥/);
    if(pendiente)assert.doesNotMatch(avisos[0],/¥|Te levantas con/);
  });
}
