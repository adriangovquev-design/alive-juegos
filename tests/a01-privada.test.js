const test = require('node:test');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const WS = require('ws');
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
const port=3197;
async function connect() {
  const ws = new WS('ws://127.0.0.1:'+port);
  const inbox=[];
  ws.on('message', raw => inbox.push(JSON.parse(raw)));
  await new Promise((ok,fail)=>{ws.once('open',ok); ws.once('error',fail)});
  return {ws,send(type,data={}){ws.send(JSON.stringify({type,data}))},
    async read(type){
      for(let i=0;i<200;i++){
        const j=inbox.findIndex(m=>m.type===type);
        if(j>=0)return inbox.splice(j,1)[0];
        await delay(15);
      }
      throw Error(type+' ausente: '+inbox.map(m=>m.type+' '+(m.code||m.message||'')).join(','));
    }};
}
test('A01 · Texas privado para dos a cinco jugadores',async t=>{
  // No conectar por accidente con otro servidor que ya ocupe el puerto.
  const listen = `
    const {server}=require('./server.js');
    const avisar=()=>process.send({puerto:server.address().port});
    if(server.listening) avisar(); else server.once('listening',avisar);
  `;
  const server=spawn(process.execPath,['-e',listen],{
    env:{...process.env,PORT:String(port)},stdio:['ignore','ignore','pipe','ipc'],windowsHide:true});
  t.after(()=>server.kill());
  let motivo='';
  server.stderr.on('data',buf=>{
    // Solo el tipo de error, nunca todo el entorno ni la salida privada.
    const codigo=String(buf).match(/MODULE_NOT_FOUND|EADDRINUSE|EACCES|SyntaxError/);
    if(codigo) motivo=codigo[0];
  });
  await new Promise((ok,fail)=>{
    const timer=setTimeout(()=>fail(Error('Servidor A01 sin escucha confirmada en '+port)),10000);
    server.once('error',e=>{clearTimeout(timer);fail(e)});
    server.once('close',(code,signal)=>{
      clearTimeout(timer);
      fail(Error('Servidor A01 terminó antes de escuchar en '+port+' ('+(signal||code)+') '+motivo));
    });
    server.once('message',m=>{
      clearTimeout(timer);
      if(m?.puerto===port) ok(); else fail(Error('Puerto inesperado del servidor A01'));
    });
  });
  for(let n=2;n<=5;n++){
    const clients=[];
    for(let i=0;i<60&&!clients.length;i++){
      try { clients.push(await connect()); } catch {await delay(100)}
    }
    assert.ok(clients.length,'Servidor A01 sin conexión WebSocket tras 60 intentos en '+port);
    const host=clients[0];
    host.send('create_room',{game:'texas',lang:'es'});
    const room=await host.read('room_created');
    assert.equal(room.isPrivate,true);
    assert.equal(room.roomId.length,6);
    for(let i=1;i<n;i++){
      const c=await connect();
      clients.push(c);
      c.send('join_room',{roomId:room.roomId});
      const joined=await c.read('room_joined');
      assert.equal(joined.playerIndex,i);
      c.send('player_ready',{ready:true});
    }
    await delay(150);
    host.send('player_ready',{ready:true});
    host.send('start_game');
    const hands=await Promise.all(clients.map(c=>c.read('game_started')));
    const turn=hands[0].state.currentPlayer;
    const active=clients[turn];
    clients[(turn+1)%n].send('game_move',{action:'fold'});
    await clients[(turn+1)%n].read('error');
    active.send('game_move',{action:'fold'});
    active.send('game_move',{action:'fold'});
    await active.read('error');
    if(n>2){
      const guest=clients[0];
      guest.ws.close();
      await delay(120);
      const back=await connect();
      clients[0]=back;
      back.send('join_room',{roomId:room.roomId,resumeToken:room.resumeToken});
      const joined=await back.read('room_joined');
      assert.equal(joined.playerIndex,0);
      assert.equal(joined.phase,'playing');
    }
    clients.forEach(c=>c.ws.close());
    t.diagnostic(n+' usuarios OK');
  }
});
