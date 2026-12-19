# Formato de mano del Entrenador (servidor)

Es el formato del replayer de `alive/poquer` (`motor.js`, `replayer.js`, `manoDesdeOnline`), con campos extra que el replayer ignora.
Cada mano de una mesa de Texas se guarda sola al terminar (`alive/entrenador-servidor.js`, hooks en `games/texas.js`).
Cartas: `As`, `Td`, `9h`, `2c` (rango + palo `s h d c`; `T` = diez). Asientos: números 0..n-1 (los asientos sin fichas no salen).

## Campos

| Campo | Significado |
|---|---|
| `id`, `sesion`, `n` | `id = <sesion>#<n>`; `n` = nº de mano dentro de la sesión (1, 2, …) |
| `creada` | ms (epoch) en que terminó la mano |
| `titulo`, `notas` | texto libre (`notas` vacío; lo rellena quien quiera) |
| `formato` | `"cash"` o `"torneo"`; `variante` siempre `"NLH"` |
| `asientos`, `boton` | nº de asientos de la mesa y asiento del botón |
| `sb`, `bb`, `ante`, `anteTipo` | ciegas; `anteTipo`: `"bb"` (lo pone la BB), `"todos"` (cash) o `"no"` |
| `straddle` | importe total del straddle (0 = sin él); `nivel` = nivel de ciegas del torneo |
| `jugadores[]` | `{s, nombre, usuario, bot, stack, cartas, heroe}`: `stack` = fichas al empezar la mano (antes de ante y ciegas); `usuario` = cuenta (null si no se identificó o es bot); `cartas` = `[c1,c2]` o `null` si no se te permiten; `heroe` = es tu asiento (solo en las respuestas de la API) |
| `acciones[]` | en orden de juego: `{j, c, t, a?}`: `j` asiento, `c` calle (`pre\|flop\|turn\|river`), `t` = `fold\|check\|call\|bet\|raise\|allin`, `a` = TOTAL apostado por ese jugador en la calle tras la acción (en `bet`, `raise` y `allin`) |
| `board` | cartas comunes repartidas (0, 3, 4 o 5; las 5 si hubo all-in) |
| `ganador` | asiento ganador si solo hay uno, si no `null` |
| `resultado` | ver abajo |
| `valida` | `true` si el motor del replayer reproduce la mano y las fichas finales cuadran con las del servidor |
| `limitacion`, `errorValidacion`, `aviso` | si `valida` es `false`: causa (ver «Limitaciones»); `aviso: "bote_partido"` = la ficha impar de un bote dividido puede diferir en 1 |

`resultado`: `{bote, ganadores[], ganancias{asiento: fichas netas ±}, termina: "fold"|"showdown", mostradas[] (asientos cuyas cartas se vieron en el showdown), posiciones{boton, sb, bb, straddle}, botes[{cant, jugadores[], ganadores[]}]}`.

Para pasarla al replayer tal cual: `guardarManoExterna({ ...mano, id: nuevoId, creada: Date.now() })` (los campos extra se ignoran; `heroe` ya viene marcado).

## Privacidad
El servidor guarda las cartas de todos, pero la API entrega a cada persona **solo sus cartas y las mostradas en el showdown** (`resultado.mostradas`); las demás van a `null`. Sin excepciones (tampoco administradores). Un jugador que gana por fold no enseña nada.

## Limitaciones conocidas del replayer (no del servidor)
- `bb_corta`: alguien no tiene fichas ni para sus ciegas/ante (p. ej. BB con menos que la ciega). El servidor exige igualar la ciega entera (norma habitual) y el replayer solo lo puesto: el replayer no la reproduce bien. Los datos del servidor son correctos (`resultado.ganancias` vale).
- Bote dividido con ficha impar: el servidor la da al jugador a la izquierda del botón; el replayer, al primero de la lista (diferencia de 1 ficha, `aviso: "bote_partido"`).
- Si una mano no termina (se cierra la mesa a mitad, se vuelve a la sala), no se guarda.

## Ejemplo real (visto por Ana, asiento 0; Beto tiró sin mostrar)
```json
{
  "id": "K7M2QX_20261219-033716Z#1", "sesion": "K7M2QX_20261219-033716Z", "n": 1, "creada": 1797651436558,
  "titulo": "Mano 1 · sala K7M2QX", "formato": "torneo", "variante": "NLH", "asientos": 3, "boton": 0,
  "sb": 10, "bb": 20, "ante": 0, "anteTipo": "no", "straddle": 0, "nivel": 1,
  "jugadores": [
    { "s": 0, "nombre": "Ana",   "usuario": "ana",   "bot": false, "stack": 1000, "cartas": ["5s", "Th"], "heroe": true },
    { "s": 1, "nombre": "Beto",  "usuario": "beto",  "bot": false, "stack": 1000, "cartas": null,         "heroe": false },
    { "s": 2, "nombre": "Carla", "usuario": "carla", "bot": false, "stack": 1000, "cartas": ["Kc", "Qc"], "heroe": false }
  ],
  "acciones": [
    { "j": 0, "c": "pre",   "t": "raise", "a": 60 }, { "j": 1, "c": "pre", "t": "fold" }, { "j": 2, "c": "pre", "t": "call" },
    { "j": 2, "c": "flop",  "t": "check" }, { "j": 0, "c": "flop", "t": "bet", "a": 80 }, { "j": 2, "c": "flop", "t": "call" },
    { "j": 2, "c": "turn",  "t": "check" }, { "j": 0, "c": "turn", "t": "check" },
    { "j": 2, "c": "river", "t": "check" }, { "j": 0, "c": "river", "t": "check" }
  ],
  "board": ["6d", "9d", "4h", "Js", "7h"], "ganador": 2, "notas": "",
  "resultado": { "bote": 290, "ganadores": [2], "ganancias": { "0": -140, "1": -10, "2": 150 }, "termina": "showdown", "mostradas": [0, 2],
    "posiciones": { "boton": 0, "sb": 1, "bb": 2, "straddle": null }, "botes": [{ "cant": 290, "jugadores": [0, 2], "ganadores": [2] }] },
  "valida": true
}
```

## API (identificado con la cuenta/PIN de A'LIVE)
Autenticación: cabecera `Authorization: Bearer <ficha>` (la `ficha` que devuelve `POST /api/alive/entrar`) **o** la cookie `entrenador` (HttpOnly) que pone `POST /api/entrenador/cookie` con esa misma cabecera. Sin ella: 401.

- `GET /api/entrenador/sesiones` → `{"sesiones":[{"id":"K7M2QX_20261219-033716Z","fecha":"2026-12-19T03:37:16.000Z","fin":"…","sala":"K7M2QX","manos":8,"manosMias":8,"resultado":-340,"marcadas":1,"formato":"torneo","ciegas":"10/20","jugadores":["Ana","Beto","Carla"]}]}` (más reciente primero; solo tus sesiones; `resultado` = fichas netas tuyas)
- `GET /api/entrenador/sesion/:id[?desde=N]` → `{"id","sala","fecha","fin","yo":"ana","manos":[<mano filtrada>…],"marcas":{"3":{"nota":"…","t":1797651436558}}}` (`desde`: solo manos con `n > N`). 404 si no existe o no estuviste.
- `POST /api/entrenador/marcar` `{"sesion":"…","mano":3,"nota":"Revisar el call del river"}` (JSON; `"marcada":false` la quita) → `{"ok":true,"marca":{"nota":"…","t":…}}`. Las marcas son de cada persona.
- `POST /api/entrenador/cookie` (Bearer) → fija la cookie; `POST /api/entrenador/salir`; `GET /api/entrenador/yo` → `{"usuario","mostrar"}`.
- `GET /entrenador/` sirve `alive/entrenador/index.html` (y el resto de archivos de esa carpeta) solo con sesión; sin sesión, página de entrada con nombre y PIN (reutiliza la sesión de `localStorage['alive-juegos-sesion']` si existe en el mismo origen).

## Guardado
Mismo mecanismo que la cartera/registro (`alive/almacen.js`): en Render, variables de entorno del propio servicio `ENTRENADOR_*` (A/B con suma de control, tope `ENTRENADOR_TROZOS` × 90 kB de base64, por defecto 6 ≈ 2000 manos de 6 jugadores (≈ 200 bytes comprimidos por mano); al llenarse se podan las sesiones más antiguas sin manos marcadas); fuera de Render, `datos/entrenador.json` (o `ENTRENADOR_ARCHIVO`).
