// Solo en local. Código del servidor y datos de prueba en una carpeta temporal.
const test = require('node:test');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {randomUUID,randomInt} = require('node:crypto');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const WS = require('ws');
const delay = ms => new Promise(ok=>setTimeout(ok,ms));
const root = path.resolve(__dirname,'..');

test('A01 · reconexión y conciliación de mesa con cartera local', {timeout:30000}, async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mesa-a01-'));
  const sockets=new Set();
  let child;
  t.after(async()=>{
    for(const ws of sockets) ws.terminate();
    if(child && child.exitCode==null && child.signalCode==null){
      const fin=once(child,'exit');
      child.kill('SIGKILL');
      await fin;
    }
    fs.rmSync(dir,{recursive:true,force:true});
  });
  for(const name of ['server.js','startup-port.js','games/lib','games/texas.js','lang','alive/servidor.js','alive/cartera.mjs','alive/almacen.js'])
    fs.cpSync(path.join(root,name),path.join(dir,name),{recursive:true});
  for(const name of ['bots','public'])fs.mkdirSync(path.join(dir,name),{recursive:true});
  const pin=String(randomInt(100000,1000000));
  const env={NODE_PATH:path.join(root,'node_modules'), JUEGOS_SECRETO:randomUUID(),
    ALIVE_USUARIOS:Array.from({length:14},(_,i)=>'p'+i+':Prueba:'+pin).join(',')};
  // El servidor decide el puerto real en el proceso hijo. Nunca conectar a una mesa preexistente.
  const codigo=`
    const net=require('node:net'), listen=net.Server.prototype.listen;
    net.Server.prototype.listen=function(){return listen.call(this,0,'127.0.0.1')};
    const {server}=require('./server.js');
    server.once('listening',()=>process.send(server.address().port));
    // Fallo transitorio de la cartera de prueba. Se conserva el flujo real del reintento.
    process.on('message',({fallo})=>{
      const cobrar=globalThis.aliveCobro;
      globalThis.aliveCobro=async(id,importe)=>{
        if((fallo==='recarga')!==(importe===0)) return cobrar(id,importe);
        globalThis.aliveCobro=cobrar;
        // La respuesta se pierde después de persistir. El reintento debe ser idempotente.
        if(fallo==='respuesta') await cobrar(id,importe);
        return {status:503,d:{error:'Prueba'}};
      };
      process.send('listo');
    });
  `;
  async function iniciar(){
    child=spawn(process.execPath,['-e',codigo],{cwd:dir,env,stdio:['ignore','ignore','ignore','ipc']});
    const [port]=await Promise.race([once(child,'message',{signal:AbortSignal.timeout(6000)}),
      once(child,'exit').then(()=>{throw Error('El proceso terminó antes de escuchar')})]);
    assert.ok(Number.isInteger(port)&&port>0);
    return '127.0.0.1:'+port;
  }
  let host=await iniciar();
  async function api(route,body,ficha){
    const headers={'Content-Type':'application/json'};
    if(ficha)headers.Authorization='Bearer '+ficha;
    const r=await fetch('http://'+host+'/api/'+route,{headers,method:body?'POST':'GET',
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(4000)});
    assert.equal(r.status,200,route+' HTTP '+r.status);
    return r.json();
  }
  async function conectar(){
    const ws=new WS('ws://'+host), cola=[];
    sockets.add(ws);
    ws.on('message',raw=>cola.push(JSON.parse(raw)));
    await once(ws,'open');
    return {ws,send(type,data={}){ws.send(JSON.stringify({type,data}))},
      async leer(type){
        for(let i=0;i<200;i++){
          const j=cola.findIndex(x=>x.type===type||x.type==='error'||x.type==='cash_cobrado'||x.type==='cash_pendiente');
          if(j!==-1){
            const [m]=cola.splice(j,1);
            assert.equal(m.type,type,'Esperaba '+type+', recibido '+m.type+' '+(m.code||''));
            return m;
          }
          await delay(10);
        }
        throw Error('Sin respuesta '+type);
      }};
  }
  const usuarios=[];
  for(let n=2;n<=5;n++){
    const jugadores=[];
    let roomId;
    for(let i=0;i<n;i++){
      const usuario='p'+usuarios.length;
      const {ficha}=await api('alive/entrar',{usuario,pin});
      const saldo=async()=>api('cartera',null,ficha);
      const entrar=async()=>api('cartera/sentarse',{nivel:'n10',importe:800},ficha);
      const inicial=(await saldo()).saldo;
      const c=await conectar(), cash=await entrar();
      c.send(i?'join_room':'create_room',{game:'texas',lang:'es',cash,roomId});
      const m=await c.leer(i?'room_joined':'room_created');
      if(!i)roomId=m.roomId;
      assert.equal(m.roomId,roomId);
      assert.equal(m.isPrivate,true);
      assert.equal(m.playerIndex,i);
      assert.equal((await saldo()).enMesa,800);
      const p={c,inicial,entrar,saldo,resumeToken:m.resumeToken};
      jugadores.push(p); usuarios.push(p);
    }
    jugadores[0].c.send('start_game');
    const inicio=await Promise.all(jugadores.map(p=>p.c.leer('game_started')));
    let estado=inicio[0].state;
    const idx=(estado.currentPlayer+1)%n, p=jugadores[idx];
    const cerrado=once(p.c.ws,'close');
    p.c.ws.terminate(); await cerrado;
    p.c=await conectar();
    p.c.send('join_room',{roomId,resumeToken:p.resumeToken});
    const vuelta=await p.c.leer('room_joined');
    assert.equal(vuelta.playerIndex,idx);
    assert.equal(vuelta.phase,'playing');
    assert.deepEqual(vuelta.state.chips,estado.chips);
    assert.equal((await p.saldo()).enMesa,800);
    p.c.send('cash_recompra',{cash:await p.entrar()});
    assert.equal((await p.c.leer('cash_recarga')).importe,800);
    for(let k=0;k<n && estado.winner==null;k++){
      jugadores[estado.currentPlayer].c.send('game_move',{action:'fold'});
      const vistas=await Promise.all(jugadores.map(x=>x.c.leer('game_state')));
      estado=vistas[0].state;
    }
    assert.notEqual(estado.winner,null);
    assert.equal(estado.chips.reduce((a,b)=>a+b,0),800*n);
    for(const [i,x] of jugadores.entries()){
      const fallo=n===3 && i===idx?'recarga':n===2 && i===0?'principal':n===4 && i===1?'respuesta':null;
      if(fallo){
        const listo=once(child,'message');
        child.send({fallo});
        await listo;
      }
      x.c.send('cash_levantarse'); x.c.send('cash_levantarse');
      const cobro=await x.c.leer(fallo?'cash_pendiente':'cash_cobrado');
      if(fallo){
        assert.equal(cobro.importe,undefined);
        if(fallo!=='respuesta') assert.equal((await x.saldo()).enMesa,800);
      }
      else {
        assert.equal(cobro.importe,estado.chips[i]+(i===idx?800:0));
        assert.equal((await x.saldo()).enMesa,0,'Solo confirmar tras liquidar todos los tickets');
      }
      x.esperado=x.inicial-800+estado.chips[i];
      x.salidas=i===idx?2:1;
      x.c.ws.close();
    }
    for(const x of jugadores){
      let cuenta=await x.saldo();
      for(let k=0;cuenta.enMesa && k<120;k++){await delay(20);cuenta=await x.saldo()}
      assert.equal(cuenta.enMesa,0);
      assert.equal(cuenta.saldo,x.esperado);
      assert.equal(cuenta.movimientos.filter(m=>m.tipo==='salida').length,x.salidas);
    }
    t.diagnostic(n+' usuarios, reconexión, recompra y liquidación correctas');
  }
  // Dejar que se procese también el reintento tras la respuesta perdida.
  await delay(1200);
  const fin=once(child,'exit');
  child.kill('SIGKILL'); await fin;
  host=await iniciar();
  for(const x of usuarios){
    const cuenta=await x.saldo();
    assert.equal(cuenta.saldo,x.esperado);
    assert.equal(cuenta.enMesa,0);
    assert.equal(cuenta.movimientos.filter(m=>m.tipo==='salida').length,x.salidas);
  }
  t.diagnostic('14 saldos persistentes después de reiniciar tras la liquidación');
});
