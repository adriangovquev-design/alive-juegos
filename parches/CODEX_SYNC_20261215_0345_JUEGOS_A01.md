# A01 · Segundo corte · PARCIAL
PR #2. Se replicó la corrección del Worker en alive/cartera.mjs, idéntico por SHA-256. La petición de saldo ficticio idéntica en menos de 60 s para el mismo usuario y aún pendiente devuelve el mismo identificador. Se conservan solicitudes distintas y de otro usuario. tests/a01-cartera.test.js y tests/a01-privada.test.js pasaron. node scripts/run-tests.js terminó con 835 pruebas, 829 aprobadas, seis omitidas y cero fallos. Pendiente comprobar conciliación, desconexión a mitad de cobro y PIN de cuenta en móviles reales.

Corte 20261215_0345 (París). Rama codex/A01-lanzamiento sha 1a8e29bd4a8174aa04ff38e67ea1b18d88cd476d
