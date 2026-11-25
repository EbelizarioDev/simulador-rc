# Render 3D — v1 M2, slice 1

Feature: el visor 3D que vuela el modelo que ya existe, en el navegador: la primera mitad de M2
de `docs/plan.md` (campo, cámaras, el avión a escala real). Un avión con forma de avión, un plano
con pista, un horizonte con niebla, tres cámaras y un HUD, y **una sola ruta de física**: el visor
lee el estado del core y le entrega el stick, nunca integra nada por su cuenta.
Referencia: `src/data/aircraft/ranger-v2-1220.json` (toda dimensión del avión), `tools/demo/`
(el mapeo de teclas y los instrumentos que el dueño ya conoce del demo de terminal) y
`odd/tasks/flight-core.md` (lo que el modelo mide y lo que todavía no).

## Specs

**S1 — En 3D, con forma de avión, y el nivel de detalle lo decide el agente.**
> "Quiero que sea en 3D, no necesariamente tan detallado aún, pero si que tenga la forma de avión. Decide tu usando esa información."

Consecuencia: primitivas y geometría generada en código — ala, cola, hélice, tren y una pista de
cabina —, no un GLTF, no un asset descargado, no un servicio en la nube. El detalle exigido es
"se lee como un avión", no fotografía.

**S2 — Si se puede correr una demo, hay que hacerlo, para juzgar el modelo a mano.**
> "si es posible correr una demo, hay que hacerlo, para revisar manualmente como se siente el modelo"

Consecuencia doble. Primero: `npm run dev` sirve la escena en el navegador sin build previo y
`npm run build` deja un bundle que también corre. Segundo, y más importante: si el punto es
juzgar el modelo, el visor **no puede mejorarlo**. La velocidad del HUD se lee como múltiplo de la
velocidad de pérdida derivada, como en el demo de terminal, y la rotación tardía y plana del
despegue se ve tal cual es — el `MISS` conocido de §7.8 —, sin animación de morro arriba que
disimule el defecto.

**S3 — Cada dimensión sale del archivo de datos.**
> `src/data/aircraft/ranger-v2-1220.json`

Consecuencia: la envergadura, el largo total, el ala, la cola horizontal (span y área), la cola
vertical (área), las tres estaciones del tren con su radio de rueda y la hélice (diámetro y paso)
se leen de ahí y se pasan al constructor como argumento. Ninguna medida del avión se escribe a
mano en `src/render/`, y un test construye un avión con otra envergadura y otro largo para probar
que la malla los sigue.

## Tasks

| ID | Task | Specs | Route | Commit |
|---|---|---|---|---|
| T1 | Scaffold: Vite + TypeScript + `three`, `npm run dev` y `npm run build`; nada nativo, ningún CDN en tiempo de ejecución, y el `npm test` / `npm run demo` existentes intactos | S1, S2 | worker | `—` |
| T2 | Geometría: el airframe desde las dimensiones del archivo de datos, como funciones puras que devuelven geometría y las dimensiones que usaron, con tests | S1, S3 | worker | `—` |
| T3 | Escena y app: piso con pista, cielo con niebla, sol más ambiente, cámaras, HUD en HTML, entrada y lazo de paso fijo sobre `FIXED_STEP_SECONDS` | S1, S2 | worker | `—` |
| T4 | Verificación: `npm run build`, los tests de geometría, y lo que un humano tiene que mirar y sentir volando | S2, S3 | humano | `—` |

Dependencies: T1 → T2 → T3 → T4. T2 va antes de T3 porque la escena tiene que poder colgar un
avión ya medido; T4 no puede hacerla un agente porque el criterio es "se siente como el mío" y
eso lo juzga el dueño volándolo.

Not in this feature: campo con pasto y obstáculos, modelos de avión por configuración, sombras
por zonas de daño, lecciones, diagnóstico, ratón o gamepad, y todo lo que `docs/plan.md` §1 deja
fuera de v1. La cámara de cabina es la posición del piloto dentro del modelo, no una vista FPV
con instrumentos a bordo.

## Log

**L1** (pedido original):
> Quiero que sea en 3D, no necesariamente tan detallado aún, pero si que tenga la forma de avión. Decide tu usando esa información.

**L2**:
> si es posible correr una demo, hay que hacerlo, para revisar manualmente como se siente el modelo

**L3** (T1–T3 implementadas; el commit es del padre, por eso las cuatro filas quedan en `—`).
Slice 1 de M2 entregada: `npm run dev` abre el visor y `npm run build` lo deja en `dist/`.

- **T1 — scaffold.** `pnpm add three@^0.187.0` (dependency) y `pnpm add -D vite@^7.3.8
  @types/three@^0.187.0`; `package.json` gana `dev`, `build` y `preview`. `tsconfig.json` gana
  `DOM`/`DOM.Iterable` en `lib`, `resolveJsonModule` (el visor importa el archivo de datos como
  JSON, que es lo que hace Vite en el bundle; el core lo sigue leyendo con `node:fs`) y
  `vite.config.ts` en el `include`. Nada nativo, ningún CDN, ningún asset binario: el pasto es
  un `DataTexture` generado por un LCG sembrado y las marcas de la pista son geometría.
- **La regla que apareció al implementar, y que vale más que el scaffold.**
  `tests/unit/simulation.test.ts` recorre todo `src/` y falla si un `.ts` contiene
  `performance.now`, `Date.now`, `new Date`, `requestAnimationFrame`, `setTimeout` o
  `setInterval`. No se tocó el test: el reloj y la cola de frames viven en `index.html` y
  `src/app/main.ts` los recibe inyectados (`FrameHost`), así que `src/` sigue siendo importable
  headless y el lazo del visor se puede testear con tiempo falso. El primer intento tenía el
  `performance.now()` en `src/app/main.ts` y el rojo fue el test existente, no el nuevo.
- **T2 — el airframe, medido.** Cada parte toma una dimensión del archivo de datos y las que el
  archivo no trae son razones declaradas *de* una dimensión publicada, no números sueltos:

  | parte | de dónde sale |
  |---|---|
  | fuselaje | largo total 0.947 m, de la punta del spinner a la salida del rudder; ancho 0.35 x diámetro de hélice y alto 0.55 x cuerda media (razones declaradas) |
  | ala | envergadura 1.22 m, área 0.254 m² (cuerda media 0.2082 m), raíz 0.2449 / punta 0.1715 por una razón de conicidad 0.7 declarada; borde de ataque a 0.055 m delante del CG (`cgFromLeadingEdge.nominal`), sobre el lomo del fuselaje |
  | cola horizontal | span 0.42 m y área 0.036 m² (cuerda media 0.0857 m), con borde de salida en la punta de la cola |
  | cola vertical | área 0.022 m²; altura = 0.5 x span de la cola horizontal (razón declarada) ⇒ 0.21 m, raíz 0.1397 m |
  | hélice | diámetro 0.254 m y paso 0.127 m; la incidencia de pala sale de `atan2(paso, 2π·0.75·radio)` = **11.98°**, y la pala se gira por ella |
  | tren | morro 0.456 m adelante del CG, principales 0.094 m atrás, semi-vía 0.128 m (trocha 0.256 m), radio de rueda 0.028 m, eje 0.105 m bajo el CG |
  | cabina | una burbuja en la estación del piloto, 0.18 m delante del CG; la cámara de cabina se pone ahí, así que las dos no pueden discrepar |

  Sin diedro, deliberado: el archivo no trae un ángulo y `clBetaPerRad = -0.09` es un coeficiente,
  no una medición de la V; derivar un ángulo de él sería inventar una geometría que la física no
  lee. La rueda se dibuja con 48 lados y el test la mide entre su círculo inscrito y el
  circunscripto en vez de fingir que un polígono es redondo.
- **Hallazgo, y es para la cinta métrica del dueño.** Las estaciones longitudinales del archivo de
  datos no entran en el largo publicado: 0.456 (morro) + 0.55 (brazo de cola) + 0.107 (cuerda raíz
  de la cola horizontal) = **1.113 m** contra los **0.947 m** publicados, 0.166 m de más, y encima
  el spinner tiene que quedar delante de la rueda de morro. La malla obedece el largo publicado
  —los extremos son un hecho y el brazo de cola es una estimación— y coloca las superficies de
  cola tan atrás como el fuselaje permite: el brazo visual queda en **0.347 m** contra los
  **0.55 m** que usa la física. Como `Cm_α` y `Cm_δe` escalan con ese brazo, la cola del modelo es
  del orden de **1.6x** más potente de lo que un fuselaje del largo publicado puede alojar. Dos
  medidas del dueño lo separan: CG → cuarto de cuerda de la cola horizontal, y CG → eje de la rueda
  de morro. Si el brazo real es ~0.35 m, entonces la rotación tardía y plana del despegue (§7.8)
  es todavía más atribuible al throw de 10 mm que vuela o a A11, y no a la cola.
- **Lo cosmético, dicho como cosmético.** El fuselaje se afina a 17 mm de medio alto en la cola
  (razón declarada), así que la cola visual parece montada en un palo; el cono de cola real del
  Ranger es más ancho. No toca la física y no se inventó un ensanche: es una razón para mirar.
- **T3 — escena y app.** Piso de 4 km con niebla de 80 a 900 m hacia el color del cielo (la
  transición *es* el horizonte), pista de 120 x 6 m que corre al norte desde el origen con eje de
  pista y umbrales, un sol direccional con sombra que viaja con el avión más ambiente, y las tres
  cámaras: persecución (2.4 m atrás y 0.9 m arriba, sin banquear con el avión, con un lag de 0.12 s
  independiente del frame rate), cabina (dentro de la carlinga, solidaria a la actitud) y lateral
  fija (a 8 m del eje, mirando siempre al avión: la vista del flare). El HUD es HTML y repite los
  instrumentos del demo de terminal; la velocidad se lee además como múltiplo de `stallSpeed`, que
  es lo que hace honesto el juicio. Entrada: mismo mapeo de teclas, un notch por pulsación y rampa
  a 20 notches por segundo mientras se sostiene — la misma velocidad de recorrido que el
  autorepeat del terminal — y la posición se queda donde el piloto la dejó.
- **Otra cosa que el visor destapó, y se corrigió en el HUD.** Después de un porrazo el avión
  puede quedar con un punto de contacto bajo el plano: el modelo de suelo resuelve contactos hasta
  5 mm y a partir de ahí los saltea, que es lo que impide que el plano sea una red que devuelva al
  aire un avión que se dio vuelta. La etiqueta del demo de terminal dice `ON THE STRIP` en ese
  estado, mientras el altímetro marca **-0.32 m** y la actitud **-36°**. El HUD del visor dice
  `BELOW THE STRIP (tumbled)` cuando el punto más bajo está más de los mismos 5 mm bajo el plano,
  y un test lo fija con esa tolerancia. No es física nueva: es no mentir sobre lo que se está
  viendo.
- **Verificación.** Rojo observado primero (`npx vitest run tests/render` → 8 archivos,
  `Cannot find module '../../src/app/flight'` y los demás módulos que todavía no existían), verde
  después con **81 tests en 9 archivos** (la geometría, el mapeo de frames, el airframe armado, las cámaras, las lecturas, el teclado, el lazo, el HUD y los dos límites de arquitectura). Sobre el modelo no se movió un número: la suite completa
  pasa de 263 a **344 tests verdes** y el diferencial de física es cero porque no se tocó `src/core`,
  `src/data`, `src/sim` ni `tools/`. `npm run demo -- --smoke=5` sigue despegando a los 4 s y sale
  con 0. `npx tsc --noEmit` limpio, `npm run build` en 1.4 s (564 kB, 147 kB gzip, `three` es casi
  todo), y `npm run dev` sirve la página, su módulo inline, `src/app/main.ts` y `src/core/simulation.ts`
  con 200; el servidor se apagó y el puerto quedó cerrado.
- **Un guardián que el `lib` nuevo debilitaba, y se reemplazó.** Antes de esta slice,
  `tsconfig` no tenía `DOM`, así que un `document` en `src/core/` era un error de compilación: la
  regla "el core no toca el DOM" se enforceaba con el tipo. El visor necesita los tipos del DOM, y
  con eso se fue esa mitad del guardián. `tests/render/architecture.test.ts` la repone leyendo el
  código (sin comentarios, porque `ground.ts` habla de un "window" de barridos y `telemetry.ts` de
  un ring buffer) y falla si `src/core/` o `src/sim/` usan un global del navegador; la otra mitad
  falla si `src/render/` o `src/app/` importan un builtin de `node:`. El rojo se observó: la
  primera versión marcaba tres archivos del core y del sim por prosa, que es exactamente el ruido
  que la versión final separa.
- **Lo que no se pudo verificar acá, y hay que decir.** Este host no tiene navegador: la escena se
  verificó estructuralmente —la silueta del grupo armado se proyectó a ASCII en vistas lateral y
  de arriba y se lee como un avión, con el ala alta en el lomo, la cola en el extremo, las tres
  ruedas en sus estaciones y la cabina delante del ala— y la capa de app se voló headless por el
  HUD a 60 fps simulados, pero **ningún píxel se miró**. Eso es T4, y es del dueño.
