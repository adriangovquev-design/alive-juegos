// A'LIVE: registro de actividad también en los juegos (Adrián 14-dic 13:16). Usa el mismo módulo que el póker.
// Apunta pantallas, errores, conexión y el TIPO de cada mensaje al servidor (nunca su contenido: ni chat ni nombres).
import { iniciarRegistro, registrar } from '/poquer/registro.js';
let quien = ''; try { quien = (JSON.parse(localStorage.getItem('alive-juegos-sesion') || 'null') || {}).nombre || localStorage.getItem('alive-usuario') || ''; } catch {}
iniciarRegistro(location.origin, quien || 'invitado', 'juegos');
registrar('pagina', { a: location.pathname });
const enviar = WebSocket.prototype.send;
WebSocket.prototype.send = function (d) { try { const m = JSON.parse(d); if (m && m.type && m.type !== 'ping') registrar('juego_envia', { type: m.type, game: m.data && m.data.game }); } catch {} return enviar.call(this, d); };
