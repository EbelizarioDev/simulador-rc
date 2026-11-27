# Flight core — v1 F0 (M0 + M1)

Feature: a headless, deterministic flight core calibrated against the owner's FMS Ranger V2
1220 mm, plus the telemetry recorder that every later lesson and diagnosis depends on.
Milestones M0–M1 of `docs/plan.md`. No renderer, no UI, no input device in this feature.
Reference: `GLOSSARY.md` (vocabulary), `docs/calibration/ranger-v2-1220.md` (targets),
`docs/adr/0001`–`0004` (settled decisions).

## Specs

**S1 — El avión de referencia es el del dueño, no un entrenador genérico.**
> "Antes de aprobar quiero que uses el modelo de mi avión personal. Es un FMS Ranger V2 de 1220mm, revisa toda la información tanto las especificaciones técnicas como el diseño del avión (se basa en un Cessna 152)."

**S2 — Ese avión es la prueba del modelo, y el dueño lo juzga.**
> "Usando ese como nuestra prueba puedo decirte si se comporta como debería o no."

**S3 — Solo ala fija.**
> "Q2. Si"
(aceptación de la ronda 1, Q2: alcance = ala fija; helicópteros y multirotor/FPV fuera.)

**S4 — Tres ejes de configuración, combinables libremente, y los tres cambian el vuelo de verdad.**
> "creo que podría ser un avión con distintas versiones, un entrenador ala alta que pueda cambiar su configuración de tren de aterrizaje de tricilo a taildragger, además que se pudiera escoger entre nitro y eléctrico, y su composición de madera balsa o Foam."
> "Q2, Libre."
> "Q3, si."
(aceptación de la ronda 4: Q2 = combinación libre, Q3 = los ejes tocan la física, ninguno es cosmético.)

**S5 — El daño es ligero, por zonas, y su causalidad emerge de dónde y con cuánta energía golpeó.**
> "un modelado de daño ligero podría ayudar más a entender que fue lo que sucedió, no necesariamente muy detallado pero si por ejemplo, un ala se golpea y hace que el modelo se golpee con el motor directo al suelo, el daño crítico sería un daño en la hélice o en la montura del motor."
> "Q1. Cuatro, Q2. Por vuelo."
(cuatro zonas de daño; el daño no persiste entre vuelos.)

**S6 — El modelo de vuelo propio tiene que poder explicar el porrazo.**
> "Q2, si"
(aceptación de la ronda 3, Q2: modelo 6DOF propio por coeficientes derivados de geometría, en lugar de un motor caja negra o de una tabla calibrada "a ojo"; la razón aceptada es que la explicación causal del porrazo exige conocer α, velocidad y margen de pérdida.)

**S7 — Atmósfera con viento y ráfagas configurables.**
> "Q3, si"
(aceptación de la ronda 3, Q3.)

**S8 — Flotadores fuera de v1; el eje de tren queda triciclo/convencional.**
> "si es posible agregarlos sin afectar el plan hazlo, si no, quédate con las configuraciones de tren de aterrizaje"
(se resolvió que sí afectan el plan: exigen superficie de agua, régimen hidrodinámico y una calibración sin verdad de referencia; ver `docs/plan.md` §1.)

**S9 — A medio acelerador el avión vuela nivelado, sin trim de por medio.**
> "el Ranger al 50% del acelerador debe de volar completamente nivelado, ni subir ni bajar. En condiciones de viento eso se soluciona con trim, pero en este caso no vamos a tomar en cuenta el trim, aun."

Consecuencia técnica: el modelo necesita un punto de recorte propio, no un piloto sosteniendo
elevador. Eso exige el término que faltaba: el momento de cabeceo a sustentación nula (`Cm0`)
y la contribución de la propia ala a la rigidez de cabeceo. El requisito se cumple en aire
quieto; con viento y ráfagas no, porque ahí recortar es trabajo del piloto y quedó explícito
que el trim no entra todavía.

## Tasks

| ID | Task | Specs | Route | Commit |
|---|---|---|---|---|
| T1 | Convenciones de unidades (SI) y frames — Cuerpo: X adelante, Y derecha, Z **abajo** (right-handed, alineado con NED) — con tests que fijan los signos de α, β y momentos | S6 | worker | `7f21d41` |
| T2 | Esquema de parámetros del Ranger y **valores derivados** (AR, MAC, carga alar, inercia desde geometría); nada derivable se escribe a mano | S1, S2 | inline | `1018904` |
| T3 | Curvas aerodinámicas: CL(α) lineal, CLmax, pérdida progresiva post-α_stall, CD(α) parásita + inducida | S6 | inline | `8a027ac` |
| T3b | Derivadas de estabilidad y control derivadas de la geometría de cola (Cm_α, Cm_δe, Cl_δa, Cn_δr, CY_β) | S6 | inline | `974173b` |
| T2b | Caída de empuje derivada del paso de hélice y las RPM; el coeficiente escrito a mano apagaba el motor bajo la pérdida | S1, S2, S6 | inline | `—` |
| T4 | Integrador 6DOF a paso fijo 1/250 s, determinista, sin reloj de pared en el core | S6 | inline | `e5ad42c` |
| T5 | Atmósfera: viento constante + ráfagas desde generador sembrado (reproducible) | S7 | inline | `4541c7c` |
| T6a | Balance de cabeceo completo y punto de recorte: `Cm_α` con la contribución del ala desde el CG publicado contra un centro aerodinámico al 25 % de la MAC, `Cm0` derivado del requisito S9, y `trimPoint(aircraft)` | S9, S6 | worker | `842f5fe` |
| T6b | Escenarios de calibración contra `docs/calibration/ranger-v2-1220.md` §3: ascenso, pérdida, viraje de 30°, planeo sin motor (el despegue pasa a T6c) | S1, S2, S9 | inline | `2f453ed` |
| T6c | Contacto con el suelo: plano, ruedas y prueba de aterrizaje, para poder medir la rodadura y el despegue | S1, S2 | — | — |
| T6d | Calibración lateral-direccional conjunta: `Cn_r`, `Cn_β`, `Cl_β`, `Cn_δr` y `Cl_p` como un solo juego, para que un viraje sostenido no derive en 8° de resbalamiento ni la corrección abra una espiral | S1, S2, S6 | — | — |
| T7 | Telemetría: frame con magnitudes cerradas, ring buffer de 5 s a 100 Hz, replay desde un script de entradas | S6 | worker | — |
| T8 | Documento de resultados: números logrados vs objetivos, y el cuestionario de verificación para que el dueño lo confronte con el avión real | S2 | worker | — |
| T9 | Bajar el costo del paso del core lo suficiente para que diez minutos de vuelo se repliquen en menos de un segundo, que es lo que M1 pedía: costaba ~40 µs por paso y diez minutos son 150 000 pasos. No bloquea v1 | S6 | worker | `—` |
| T10 | Medir el costo en **tiempo de CPU** y no en reloj de pared: los dos guards de reloj fallaron por contención del host (load average 25–66 sobre 12 núcleos), no por el costo del simulador. `replay` lee `process.cpuUsage()` y la propiedad de amplitud de ráfagas afirma una vez por eje en vez de 90 000 veces. Seguimiento de R3-002 | S2, S6 | worker | `—` |
| T11 | Tabla de sign-off: `npm run sign-off` imprime, por cada ítem de §7, el número que el modelo predice medido en el momento por el arnés de escenarios, su banda y `PASS`/`MISS`, con `prov.` en las filas de objetivo provisional y 7.8 esperando el modelo de suelo (T6c) | S2, S6 | worker | `—` |
| T12 | El número de §7.3, medido con la definición del dueño: la vuelta completa son `4.01 s` (`89.7 °/s`) integrando la **tasa de alabeo del cuerpo**, no la actitud, que da `3.28 s` y falla por bloqueo de Euler con la nariz a 83°; la banda `2.8–4.0 s` se deriva de §3 (`90–130 °/s`) y el `5.7 s` y el `3.7 s` se retiran —uno era aritmética sobre la tasa de banco pequeño y el otro la lectura de actitud que se rompe—. `tools/` y `vitest.sign-off.config.ts` entran en el `include` de `tsconfig.json` | S1, S2, S6 | worker | `—` |
| T13 | El empuje de la hélice sobre la cola y la línea de empuje que no pasa por el CG: la presión dinámica del chorro sale de la teoría de momento axial sobre el empuje que el motor está haciendo en ese instante, la porción inmersa de la cola del diámetro del disco contra la envergadura del estabilizador y su contracción por continuidad, y el brazo del empuje de la estación del motor en `pointMasses`. La rueda de nariz se descarga a **10.4 m/s** con la palanca a tope en vez de 11.6, después de 23.9 m de carrera en vez de 27.4; **no** a los 8.5–9 que predecía el diagnóstico, y la diferencia está medida: media cola dentro del chorro | S1, S2, S6 | worker | `—` |
| T14 | Read the two replay budgets on the thread that runs the replay (`process.threadCpuUsage()`), not on the whole process — at twelve files in twelve forked workers the process-wide reading counted the worker's own GC threads and reported 2,304–4,741 ms for a replay that costs 467–502 ms alone — **and charge them against a calibration measured on that thread in the same run**: CPU seconds still inflate with contention (the air guard went red at 3,739 ms against 3,000 at load average 8.36, for code nobody had slowed down), so both budgets are now ratios to a fixed arithmetic loop, `3,000 / 248.7 = 12.06` and `18,000 / 248.7 = 72.38` units — the same limits, unmoved. A sibling-thread burn test pins the instrument in both terms of the division. R3-002 closed | S2, S6 | worker | `—` |

Dependencies: T1 → T2 → T3 → T3b → T4 → T5 → T6a → T6b → T7 → T8. T6a va antes de T6b
porque calibrar escenarios contra un avión mal recortado mide el error de recorte, no el
modelo. T6c y T6d no bloquean la cadena: T6c espera el modelo de suelo y T6d espera las
mediciones del dueño (§7 del documento de calibración) para no calibrar contra una
tolerancia inventada. Esa espera la levantó el dueño: T6d se calibró con objetivos
**provisionales e inventados**, marcados como tales en §7.3/§7.4 y §8, y vuelve al banco
cuando lleguen sus mediciones. All inline except T8 and T9, which go to the writer: T8 once the scenarios exist — the results
table and the questionnaire are a bounded write over numbers that are already measured, not a
design decision — and T9 because the profile names the cost before any code moves, so the
work is bounded by that measurement rather than by a judgement call.

T3b was not in the original plan: assembling the moments for T4 needs the derivative set, and
the lateral coefficients (`lateral`) were already declared in the data file without a consumer.
It is recorded as its own task so the moment signs have a home with tests.

Not in this feature: renderer, cámaras, entrada de dispositivos, selector de configuración,
daño, lecciones, diagnóstico, persistencia.

## Log

**L1** (pedido original):
> Quiero hacer un simulador de RC, soy un entusiasta de la aviación a escala pero hay un problema, el único simulador que existe para los principiantes está detrás de una barrera de precio muy alta (RealFlight Evolution). La idea es crear un contendiente del mismo, a un precio mucho más accesible para los recién entrando al Hobby.

**L2** (ronda 1): 
> Q1, Si, Q2. Si, Q3. Se debe de aceptar un radio real pero también se debe de aceptar algún mando (Xbox o Playstation o similares), hay gente que compra sus modelos RTF, con un radio que no tiene para conectarse a un PC, Q4. Si

Hallazgo durante la ronda: el precio no es el foso (RealFlight US$69.99 en Steam; hay
simuladores gratis). El eje se mueve a enseñanza → ADR-0001.

**L3** (ronda 2): 
> Q1, Si. Q2, si y de agregado extra es la opción de vuelo libre. Q3, si.

Nota: "vuelo libre" se fija como **práctica libre**, porque en el hobby "vuelo libre"
significa volar sin radio, lo contrario de RC.

**L4** (ronda 3): 
> Q1, si. Q2, si. Q3, si, Q4, creo que podría ser un avión con distintas versiones, un entrenador ala alta que pueda cambiar su configuración de tren de aterrizaje de tricilo a taildragger, además que se pudiera escoger entre nitro y eléctrico, y su composición de madera balsa o Foam.

**L5** (ronda 4): 
> Q1, b. Q2, Libre. Q3, si. Q4, Si.

Consecuencia: el planeador sale de v1 y con él las térmicas; queda viento + ráfagas.

**L6** (ronda 5): 
> Q1, un modelado de daño ligero podría ayudar más a entender que fue lo que sucedió, no necesariamente muy detallado pero si por ejemplo, un ala se golpea y hace que el modelo se golpee con el motor directo al suelo, el daño crítico sería un daño en la hélice o en la montura del motor. Q2, estoy de acuerdo. Q3, si. Q4, si.

**L7** (ronda 5, cierre): 
> Q1. Cuatro, Q2. Por vuelo.

**L8**: 
> Acepto tu recomendación. Haz el plan de desarrollo, para que no falte nada a la hora de codificarlo, muéstramelo antes de aprobartelo.

Se acepta que el arco se aprueba en la configuración por defecto (foam / eléctrico / triciclo).

**L9**: 
> Antes de aprobar quiero que uses el modelo de mi avión personal. Es un FMS Ranger V2 de 1220mm, revisa toda la información tanto las especificaciones técnicas como el diseño del avión (se basa en un Cessna 152). Usando ese como nuestra prueba puedo decirte si se comporta como debería o no. Dicho ya esto, continúa con el documento de feature.

Investigación: el peso publicado de 1200 g corresponde a la configuración con flotadores; la
carga alar publicada (39.4 g/dm²) sólo cierra con 1000 g sobre 25.4 dm², así que la
calibración usa 1.000 kg. Aspect ratio del modelo 5.86 contra ~6.9 del Cessna 152 real: se
modela el modelo, no el 152.

**L10**: 
> Leyendo lo que estás viendo, si, el V2 cuenta con flotadores, si es posible agregarlos sin afectar el plan hazlo, si no, quédate con las configuraciones de tren de aterrizaje

Resuelto: afectan el plan (superficie de agua, régimen hidrodinámico, calibración sin verdad
de referencia), así que quedan fuera de v1. El eje de tren se nombra para admitir un tercer
valor sin refactor.

**L11**:
> No te preocupes por el gyro, lo vuelo sin el aunque haya viento, conozco bien sus capacidades, se podría quedar para una feature después para aviones que lo tengan cuando expandamos el catálogo. El Apprentice también tiene una tecnología de Gyro "SAFE". Podemos expandir en eso luego, arranca ya con T1

El gyro sale de v1 y queda como feature futura de estabilización, atada a la expansión del
catálogo (referencia: SAFE del E-flite Apprentice). El dueño vuela su Ranger sin gyro, así
que la verificación contra el avión real no queda comprometida.

Decisión técnica tomada al implementar T1: el frame del cuerpo es **X adelante, Y derecha,
Z abajo** (right-handed, alineado con NED), no Z arriba como decía el borrador del plan —
X adelante × Y derecha = Z abajo es lo único que cierra con mano derecha, y con Z abajo el
ángulo de ataque sale α = atan2(w, u), positivo con el morro por encima de la trayectoria.
Los tests de T1 fijan los signos para que nadie los mute en silencio.

**L12**:
> Okay antes de seguir, una anotación, el Ranger al 50% del acelerador debe de volar completamente nivelado, ni subir ni bajar. En condiciones de viento eso se soluciona con trim, pero en este caso no vamos a tomar en cuenta el trim, aun. Ahora si continúa con T6

De ahí sale S9 y la partición T6 → T6a + T6b. El hallazgo de α = 0 que quedó anotado abajo
es exactamente lo que este requisito prohíbe, así que deja de ser un pendiente y pasa a ser
la tarea.

- T6a → `842f5fe`, delegado a `gentle-ai-worker` en dos rondas. Primera entrega: recorte con
  `L = W` y `T = D`, que dejaba un ascenso residual de 1.4 cm/s (0.456 m en 30 s). Se rechazó:
  el requisito dice "ni subir ni bajar", y el presupuesto de 0.5 m lo había puesto el agente, no
  el dueño. Segunda ronda: balance completo con `T cos α = D` y `L + T sin α = W`, más un
  segundo error que el worker encontró solo (el arrastre inducido se calculaba con `CL = W/u`
  en vez del `CL` equilibrado, 5.4e-4 N sin contabilizar).
  Números: `Cm_α = -0.7225` (ala +0.0638, cola -0.7863), margen estático 16.06 % MAC,
  `V* = 13.561 m/s`, `α* = 1.556°`, `CL* = 0.3722`, `Cm0 = +0.0196`.
  **Verificado por el padre, no por el worker**: 60 s a 50 % exacto en aire quieto, manos fuera,
  deriva de altitud 0.00000 m y velocidad constante al quinto decimal.
- Simplificación declarada, no modelada ni omitida: la línea de empuje pasa por el CG. El motor
  está 2 cm por encima, lo que agregaría 0.029 N·m de morro abajo en la velocidad de recorte
  (~0.4° de ángulo de recorte), 0.1 N·m si la hélice diera el empuje estático. Registrado como
  A15 en el documento de calibración.
- Consecuencia de plan: **no hay modelo de suelo todavía**, así que el escenario "despegue y
  rodadura" no se puede medir honestamente. Sale de T6b y queda como T6c, con contacto con el
  plano y prueba de aterrizaje. Tampoco hay ruedas ni fricción: inventar un despegue ahora sería
  calibrar contra una ficción.

**Evidencia de implementación**:

- T1 → `7f21d41`; T2 → `1018904`. 45 tests verdes, `tsc --noEmit` limpio.
- La delegación a `gentle-ai-worker` funciona (T1), pero quedó bloqueada para T2: el writer
  exige que la raíz de sesión sea un worktree git, y esta sesión vive en `~` mientras el
  proyecto está en `~/repos/simulador-rc`. T2 se hizo inline. Para futuras features: abrir
  la sesión desde el repo, no desde `$HOME`.
- T2 requirió `@types/node` como devDependency (el test lee el JSON con `node:fs` para no
  agregar `resolveJsonModule` al core). Cambio de configuración, no de comportamiento.
- T3 → `8a027ac`, corregido en `1e40318` (el vector de sustentación se inclina **adelante**
  del eje del cuerpo, no atrás: con α > 0 el plano de sustentación no es perpendicular al
  eje X). 81 tests verdes, `tsc --noEmit` limpio.
- T3b → `974173b`. Las derivadas no se guardan: se derivan de los factores estimados del
  data file más áreas y brazos de palanca. `Cm_α` sale negativo con los valores del Ranger,
  que es la comprobación de que la cola estabiliza.
- El boceto del plan (`docs/plan.md` §2) pide el integrador semi-implícito con RK4 *detrás
  de un flag*. T4 entrega el semi-implícito; RK4 queda para cuando una comparación de
  trayectorias muestre que hace falta.
- T4 → `04a8f49` (fuerzas, momentos y empuje), `3c32127` (ecuación rotacional con el tensor
  completo) y `e5ad42c` (integrador a paso fijo). 130 tests verdes, `tsc --noEmit` limpio.
  T4 se partió en tres slices de revisión porque el ensamblado de fuerzas y el integrador
  son unidades separadas: el primero se puede leer como física, el segundo como esquema
  numérico.

- T5 → `4541c7c`. La atmósfera sale del integrador a `src/core/atmosphere.ts` y entrega
  viento como **función del tiempo simulado**, no como valor: no hay estado de generador
  escondido en el closure, así que un replay se encuentra con la misma ráfaga en el mismo
  instante. `FlightState` pasa a llevar su propio reloj por eso mismo. Las ráfagas son
  cuatro sinusoides sembradas por eje con amplitud `turbulence*sqrt(2/n)`, lo que da el RMS
  pedido y una cota de amplitud `turbulence*sqrt(2n)` que el test verifica en vez de
  suponer. 141 tests verdes.

**Defecto cerrado en T2b** (era: bloqueaba T6): `thrust.thrustFalloffPerMetrePerSecond = 0.35`
apaga el empuje a `1/0.35 = 2.86 m/s`, y la velocidad de pérdida del Ranger es 7.27 m/s.
No existe ninguna velocidad a la que el ala sostenga el peso **y** la hélice empuje, así
que con estos datos el avión no puede volar motorizado: solo planea. En crucero (12 m/s)
el arrastre de vuelo nivelado es 1.27 N y el modelo entrega 0 N. El coeficiente es
`1/V_pitch` y la hélice declarada tiene 0.127 m de paso, de modo que el valor correcto está
en el orden de 0.06, no de 0.35. Derivarlo bien exige las RPM del motor, que no están en el
data file. Se resolvió en T2b con el dueño delegando la decisión técnica al agente: `designRpm` pasa a ser
un dato **estimado** (9000 rpm estáticas) y la caída se **deriva** como `1/(pitch·rpm/60)`,
que da 0.0525 y una V_pitch de 19.05 m/s. El data file ya no declara
`thrustFalloffPerMetrePerSecond`, y un test lo verifica: nada derivable se escribe a mano.
Velocidad tope resultante ≈ 16.5 m/s, y el empuje supera al arrastre de vuelo nivelado en
todo el rango útil (por encima de la pérdida), que es la regla que los tests fijan.

**Hallazgo abierto para T6**: el modelo no tiene `Cm0` (ni la contribución de la propia ala a
la rigidez de cabeceo, sólo la cola). La consecuencia práctica es que con la palanca centrada
el avión se recorta en α = 0 y vuela a ~16.5 m/s con un descenso de ~0.9 m/s aunque vaya a
fondo: para volar nivelado hace falta un poco de elevador arriba. Es físico en el sentido de
que un avión real también se recorta con el elevador, pero un entrenador bien puesto en CG
vuela solo a una velocidad de diseño, y eso es lo que el dueño va a notar. Se resuelve en T6
derivando `Cm0` de la posición del CG contra el centro aerodinámico.

Aprendizaje de los tests: la caída libre "en aire quieto" no sirve para aislar el
integrador —apenas el avión toma velocidad aparecen sustentación y momento— y una rotación
pura en aire quieto tampoco mantiene la velocidad angular. Los tests de integración pura
corren en vacío (`density: 0`), que es la forma de aislar el esquema numérico de la aerodinámica.
- **T2 revisado con datos reales** → `9986fde`. El dueño aportó: batería 3S 2200 mAh 50C
  (masa 1.090 kg), deflexiones del manual en los rates que él vuela (alerón low 8 mm,
  elevador low 10 mm, timón high 15 mm) y la cota de empuje ("casi 1 a 1 pero no hace
  hover" ⇒ T/W < 1). Derivados actualizados: carga alar 4,29 kg/m², pérdida 7,27 m/s,
  empuje estático 9,9 N. Los milímetros se guardan como publicados y el ángulo de
  deflexión se **deriva** de una cuerda de superficie estimada.

**T6b → `2f453ed`**: cuatro escenarios en `tests/scenario/`, en aire quieto desde el estado de
recorte. La sesión anterior los había dejado como *probes* que sólo imprimían números (12 tests
verdes pero sin comparar nada); ahora cada uno afirma lo que mide, y el documento de calibración
gana §8 con la tabla logrado-contra-objetivo. 182 tests verdes, `tsc --noEmit` limpio.

Medido, contra los objetivos de §3:

- **Recorte manos fuera (S9)**: 0.00000 m y velocidad constante al quinto decimal en 30 s al
  50 %. Cumple.
- **Ascenso a fondo**: 1.89 m/s a 13.47 m/s contra un objetivo de 6–9 m/s. El test no afirma el
  número solo: afirma la identidad de potencia excedente `(T − D)·V/W`, que da 1.89. En el
  ascenso estabilizado el motor entrega 2.91 N, el arrastre a lo largo de la trayectoria es
  1.41 N y el sobrante son 1.50 N. Para subir 6 m/s haría falta que la hélice sostuviera 6.1 N a
  13.5 m/s, casi su empuje estático al 70 % de la velocidad de paso. O el objetivo se calculó
  desde T/W sin contabilidad de potencia, o A12 es demasiado pesimista con la descarga lineal.
  Lo separa el cronómetro del dueño, no otra corrida del simulador.
- **Planeo**: 9.37 : 1 con 0.95 m/s de descenso a 8.97 m/s, contra 9 ± 1.5 y ~1.0 m/s a ~9 m/s.
  Cumple. **La medición honesta exige barrer el elevador**: manos fuera en la actitud de recorte
  el avión planea 7.48 : 1 a 13.5 m/s, que es peor que el ala que tiene. El escenario barre siete
  posiciones y se queda con la mejor, y además verifica que empeora para los dos lados.
- **Pérdida a motor corto**: el ala llega al techo de sustentación a 5.68 m/s, **por debajo** de
  los 7.27 m/s derivados para 1 g. No es un defecto: un tirón a fondo rota el morro más rápido de
  lo que la trayectoria se hunde, así que el ala llega a `CL_max` mientras el avión todavía se
  desacelera en descenso. El test afirma la relación (cruce por debajo del 1 g, α en el techo,
  morro abajo 0.2 s después) en vez de la igualdad, porque un tirón brusco y una desaceleración
  lenta llegan al mismo `CL_max` a velocidades distintas y los dos están bien.
- **Alabeo a crucero**: 61.5 °/s medios hasta 30° de banco, 67 °/s sostenidos, contra 90–130 °/s.
  No cumple, 30 % abajo. La cadena es visible: `Cl_δa` 0.166/rad con el alerón de 8 mm que el
  dueño vuela, `Cl_p` −0.45, 1.20 rad/s de régimen estable en la velocidad de recorte.
- **Viraje de 30° a crucero**: 39.4 m de radio donde el banco implica 30.3 m, con **7.9° de
  resbalamiento**. No cumple. La causa está medida, no supuesta: `yawDampingPerRad` −0.6 es diez
  veces `cnBetaPerRad` 0.06, así que un viraje sostenido necesita resbalar para equilibrar el
  amortiguamiento de guiñada, y la autoridad del timón (0.45 de efectividad sobre 15 mm) no
  alcanza para reemplazar ese equilibrio. Bajando Cn_r a −0.12 el resbalamiento desaparece (0.7°
  medidos) **pero el avión entra en espiral**: de 30° a 75° de banco con 115 m perdidos en diez
  segundos, porque `clBetaPerRad` −0.05 es demasiado débil para el efecto diédrico de un ala alta.

De ahí sale **T6d**, no un cambio de dato de una línea: la corrección que quita el resbalamiento es
la que abre la espiral, así que `Cn_r`, `Cn_β`, `Cl_β`, `Cn_δr` y `Cl_p` se calibran como un solo
juego, contra tres cosas a la vez — velocidad de alabeo, radio de viraje y ausencia de espiral.
Queda anotado como A16, y §7 del documento de calibración pide los tres números que el dueño puede
medir con cronómetro: ascenso a 100 m, vuelta de alerón completa y el resbalamiento en un viraje.

Sigue sin medirse la **velocidad tope en vuelo nivelado** (~17 m/s objetivo): el escenario de
ascenso da la velocidad de ascenso, no la máxima nivelada, y ésa necesita un barrido de elevador
sosteniendo altura, como el de planeo. Queda como pendiente de T6b sin cerrar, anotado en §8.

**T7 → telemetría + replay** (delegado a `gentle-ai-worker` para el cierre; el commit lo hace el
padre). El frame, el ring buffer y el replay ya existían de una sesión interrumpida, con tres
tests en rojo. 201 tests verdes, `tsc --noEmit` limpio. Decisiones y mediciones:

- **`replay().frames` es la ventana retenida de 5 s, no la traza completa.** Es el mismo ring
  buffer que entrega el recorder en vivo y lo que dice S6 (“ring buffer de 5 s a 100 Hz”), así que
  el test que esperaba 601 frames en seis segundos contradecía al test de performance, que verifica
  500 frames tras 600 s. El test de pureza compara ahora la ventana retenida más el
  estado final, y sigue afirmando que dos corridas son idénticas; el comentario dice por qué el
  contrato es la ventana. La traza completa se verifica por `onSample`, que sí recibe las 601
  muestras.
- **Defecto cerrado de paso**: `onSample` dejaba de llamarse cuando el ring se llenaba, porque
  `replay` detectaba la muestra nueva comparando `size()`, que satura en 500. La doc del callback
  promete *todas* las muestras. Ahora detecta por la marca de tiempo de la última muestra emitida.
  Un consumidor que quería exportar la traza completa se quedaba con los primeros 5 s en silencio.
- **Costo medido**: ~40 µs por paso fijo en este entorno (150 000 pasos de diez minutos en
  5.2–5.6 s en solitario, 7.2–8.4 s con el resto de la suite corriendo al lado; una hora de vuelo
  son 900 000 pasos y 36.7 s). El costo está en `step()`, no en el recorder ni en el replay: es
  lineal en pasos y no hay defecto O(n²).
- **Presupuesto del test de performance**: 17 000 ms, poco más de 2x el peor valor observado
  (8 392 ms). No es una cota que el código no pueda sostener y sigue atrapando una regresión de
  un orden de magnitud. El objetivo de M1 (“diez minutos en menos de un segundo”) queda como **T9**,
  porque cumplirlo exige optimizar el integrador (`src/core/**`, fuera de esta unidad), no el replay.
- **El test de una hora dejó de costar 36 s**: afirma lo mismo (la ventana sigue siendo de 5 s y
  las marcas no derivan) observando 900 000 estados sintéticos con el reloj del core a 1/250 s por
  la interfaz pública del recorder, sin volar la física. 36.7 s → 0.23 s. El reloj se acumula con
  `+ FIXED_STEP_SECONDS` igual que lo hace `step()`, así que la deriva que las marcas absorben es la
  real y no la de una multiplicación más exacta que un vuelo.
- La suite completa baja de 41.9 s a 8.9 s con los 201 tests verdes.

**T8 — results document and verification questionnaire** (route `worker`; the commit is the
parent's). Two deliverables, plus the last §3 row that still had no number.

- **Measured: max level speed.** `tests/scenario/level-flight.test.ts` flies full throttle and
  bisects the elevator on the climb rate — the glide sweep's idea, but the answer is a single
  elevator position, so nine halvings pin it to 0.0002 of full travel — and then measures the
  settled state over ten seconds. RED first: the file did not exist, so
  `npx vitest run tests/scenario/level-flight.test.ts` answered "No test files found" and exited
  1. The row was unmeasured for want of a scenario, not for want of physics.
- Measured **15.70 m/s (56.5 km/h)** at full throttle with the elevator 0.137 forward of centre,
  altitude held to 1.4 cm across the ten-second window and speed drift at 0.0001 m/s.
  **Verdict: not met, 8 % below the ~17 m/s target.** The test asserts the relation, not the
  number: at that state `T cos α = 1.7485 N` against `D = 1.7491 N` (6 × 10⁻⁴ N, 0.04 %), and
  `L + T sin α = 10.6892 N` against the weight to the fifth digit. The sweep also proves it found
  a real equilibrium rather than a lucky sample: 0.05 more back pressure climbs 0.86 m/s, 0.05
  less sinks 1.15 m/s.
- **Why it misses, with the chain (§8 note 5).** 15.70 m/s is 82 % of the 19.05 m/s pitch speed,
  which is exactly the 80 % rule of thumb §4 quotes — the unloading model is behaving. The target
  is what does not fit: at 17 m/s the airframe needs 1.98 N (CL 0.238, CD 0.0441) and the propeller
  makes 1.07 N, 54 % of the drag, 0.91 N short. Reaching 17 m/s would need the thrust to unload to
  zero at 21.2 m/s instead of 19.05, i.e. ~10 030 static rpm, 11 % above A12's 9 000. So the two
  candidates are A12 and §3's row, and the tachometer — or the owner's straight run in 7.7 —
  separates them. Side note worth recording: §4's own arithmetic is 0.80 × 19.05 = 15.2 m/s, and
  the "16–18 m/s" phrasing rounds that up, which is the likeliest origin of the 17 m/s row.
  **Nothing was tuned**: the airframe is the airframe.
- **§7 rewritten from prose into an instrument.** Seven items the owner can fly plus one that says
  plainly it cannot be flown yet. Every item gives, in order: the procedure on the real aircraft
  (video frame counting when a phone is the only clock — 17–33 ms per frame, tighter than every
  tolerance below; GPS-walked ground distances; still air), the model's number with the tolerance
  its scenario pins, the decision the answer settles, and a blank `Your measurement:` line.
  The mapping exists so a "no" cannot turn into an opinion:
  - 7.1 hands-off level at 50 % → 0 m and 0 m/s over 30 s; unlocks the trim solve (`Cm0`, static
    margin, A14), and a "no" is the most serious defect the model can have, because it moves every
    other row (S9).
  - 7.2 timed climb to 100 m → 1.89 m/s, 100 m in ~53 s; **under 20 s on the real aircraft
    falsifies A12's propeller unloading, not the §3 row.**
  - 7.3 360° roll at cruise → ~5.7 s (5.4–5.9 s); falsifies either §3's band or A11's aileron
    authority.
  - 7.4 sustained 30° bank watched against the ball → 7.9° of sideslip, 39.4 m radius, ~19 s per
    circle against 14 s coordinated; unlocks A16's lateral set as one job (T6d).
  - 7.5 best glide with the throttle cut → 9.37 : 1 at 8.97 m/s, and 7.48 : 1 hands off, because
    the glide belongs to the speed held; unlocks A5, the drag polar every other row leans on.
  - 7.6 stall and which wing drops → the lift ceiling at 5.68 m/s in a full power-off pull
    (5.4–5.9 m/s). The speed settles A4; the wing drop is a **known gap**, not a calibration
    question: the lift curve is symmetric, so the model cannot drop a wing at all, and the owner's
    answer becomes the specification for a term that does not exist yet.
  - 7.7 max level speed → 15.70 m/s (15.6–15.8 m/s); unlocks A12's rpm against §3's row.
  - 7.8 takeoff run, rotation, nosewheel authority → nothing, and the section says so instead of
    pretending: v1 has no ground contact, no wheels and no friction, so a number would be
    calibrated against fiction. It is T6c's, and these three questions cannot correct any row of §8.
  The section closes with how to report back — the numbers with wind, temperature, rate settings
  and pack — and with the rule that any "no" becomes a named calibration task, never an opinion.
- **Deliberately not done.** No coefficient tuned toward 17 m/s. Takeoff, rotation and nosewheel
  authority stay unmeasured and unmeasurable until T6c; wing drop stays unmodelled. No `src/**`
  file touched and no `tests/scenario/harness.ts` change — the bisection and the level-drag helper
  live inside the new scenario, and the harness is shared by four other scenarios.
- 205 tests green, `tsc --noEmit` clean. README's test count corrected from 201 to 205.

**T9 — the fixed step costs 1.9 µs instead of 36.7 µs** (route `worker`; the commit is the
parent's). M1's last acceptance criterion is now literally met: ten minutes of flight replays in
0.35 s.

- **Profiled first, in a scratch harness outside the worktree** (a vitest rooted in a temp
  directory, 200k–500k calls per entry, warm JIT), because the `T7` log entry said where the cost
  was and not what it was. Base commit, still air, per call:

  | what | µs per call |
  |---|---|
  | `step()` total | **36.7** |
  | `zeroLiftPitchMoment()` | **34.8** |
  | `trimPoint()` | 33.2 |
  | `aerodynamicMoment()` | 35.4 |
  | `stabilityDerivatives()` | 0.069 |
  | `inertiaTensor()` | 0.149 |
  | `aerodynamicForce()` | 0.287 |
  | `thrustForce()` | 0.038 |

  So 95 % of a step was **one derived value, recomputed every step**: `aerodynamicMoment` calls
  `zeroLiftPitchMoment`, which calls `trimPoint`, which runs 64 outer halvings × 64 inner halvings
  — about 4,100 lift evaluations and 128 sines and cosines — for an answer that is a function of
  the airframe alone. Not the atmosphere (gusty air measured 36.8 µs, the same as still air), not
  allocation in the integrator, not the `Math` calls in the frame helpers.
- **Fix: the trim solve belongs to the airframe.** `trim.ts` memoises it in a
  `WeakMap<Aircraft, TrimPoint>` keyed by the instance and freezes the result. `validateAircraft`
  deep-freezes every airframe, so the key cannot change under its entry: the memo is invalidated
  by construction rather than by a rule someone has to remember. Two aircraft cannot share an
  entry, an airframe that goes away takes its entry with it, and it is not a module-level slot
  holding "the" trim point.
- **Physics did not move, bit for bit.** A differential harness measured §8's rows on the base
  commit and on this change, and every one is `Object.is`-identical, not merely equal to the third
  decimal: trim **13.561234703408212 m/s**, **1.5564359396533225°**, CL **0.3722421928449501**;
  hands-off level **0 m and 0 m/s** over 30 s; climb speed **13.468248701743702 m/s**; best glide
  **9.367675451311904 : 1** at **0.9515009581217339 m/s** sink and **8.965556787170252 m/s**;
  hands-off glide **7.477650673511108 : 1**; turn **30.60958940523399°**, **13.2572308376388 m/s**,
  **39.413142717531485 m** radius, **7.611457374169371°** sideslip; max level speed
  **15.727928803535638 m/s** at elevator **-0.138671875**. A 60 s gusty scripted replay produced
  the same final state and all 500 telemetry frames, bit for bit. No assertion in `tests/**` was
  edited to accommodate the change — the new test is an addition, not a rewrite.
- **Before → after, per step and per replay:** 36.7 → **1.94 µs** still air, 36.8 → **1.82 µs**
  gusty. Ten minutes: **5,319 ms** → **370 ms** in the profiling
  harness and **350 ms** in the unit test; with the other sixteen suite files running beside it,
  1.02–1.74 s over ten runs. A fresh airframe pays one 0.3 ms solve and nothing afterwards.
- **Nothing dominates the step any more**, which is why the work stops here: after the fix
  `aerodynamicMoment` 0.50 µs, `aerodynamicForce` 0.20, `inertiaTensor` 0.11,
  `stabilityDerivatives` 0.06, `thrustForce` 0.03, the rest the frame arithmetic. Deliberately not
  memoised: derivatives and tensor would buy ~0.17 µs (9 %) and add two caches that have to stay
  honest, and `inertiaTensor` cannot be memoised without handing out a shared object —
  `tests/unit/aircraft.test.ts` deliberately checks that mutating a returned value cannot corrupt
  the airframe.
- **Budget: 3,000 ms.** 1 s is the criterion and the replay does it in 0.35 s solo, so the
  criterion holds with a 2.9x margin. The budget is not 1,000 ms because the suite runs its files
  in parallel: the same replay measures 1.02–1.74 s beside them over ten runs, so a one-second
  budget would test the machine's load instead of the integrator. 3,000 ms is 3x the criterion and
  1.7x the worst loaded run observed, and it still fails the regression that matters — put
  per-step derived work back and it is 5.3 s solo, a factor, not a few milliseconds.
- **Test-first:** the ten-minute criterion went RED at the old cost
  (`expected 5319.355651 to be less than 1000`), then GREEN at 350 ms. The new guard
  `solves once per airframe and never answers for another one` in `tests/unit/trim.test.ts` pins
  the memo — object identity is the observable proof that no 64-halving solve ran again — and that
  a second, heavier airframe gets its own trim without moving the first one's.
- **The other half of the memo, pinned too.** The memo hands the *same* object to every step
  instead of copying it, so the freeze is not decoration: delete it and one caller writing to what
  it was given edits every later step's trim inside the core. Independent verification found that
  half unguarded — removing `Object.freeze` kept the whole suite green — so
  `hands out a trim point that a caller cannot corrupt for everyone else` now asserts the point is
  frozen, that both a plain assignment and a redefinition throw, and that the airframe still
  answers with its own numbers afterwards. RED against a mutable variant (freeze deleted, then
  restored): `expected false to be true`, and a direct write took the memo's `speedMs` from
  13.561234703408212 to 999; GREEN with the freeze in place, where the write throws
  `Cannot assign to read only property 'speedMs'` and the memo still answers 13.561234703408212.
- **The surprise worth recording:** the rule "nothing derivable is stored", implemented as "derive
  it on every call", is what made the simulator 19x slower than it needed to be. The rule was
  never the problem and the fix keeps it: the trim is still derived, once per airframe instead of
  150,000 times per replay.
- Docs corrected where they carried the old cost: the `src/sim/replay.ts` header and the
  `README.md` line that promised ~5.5 s for ten minutes. Full suite 2.37 s (8.9 s at `T7`, a
  replay this task is most of), 207 tests green, `tsc --noEmit` clean.

**T10 — el guard de `replay` mide tiempo de CPU, y la cota de ráfagas se afirma tres veces**
(route `worker`; el commit es del padre). Seguimiento de R3-002, el hallazgo de la revisión
nativa contra `d25e659`: "the wall-clock guard can fail from CPU contention on a slower machine".
La suite quedó 205/207 y **ninguno de los dos rojos era el costo del simulador**: el host estaba
en load average 25–66 sobre 12 núcleos y los dos guards midieron la presión del host.

- **El rojo, con sus mensajes exactos.** `tests/unit/replay.test.ts > replays ten minutes of
  flight inside its wall-clock budget` → `AssertionError: expected 4374.682479 to be less than
  3000` (4 401 ms). `tests/unit/atmosphere.test.ts > gusts from a seeded generator > never
  exceeds, on any axis, the amplitude its components can sum to` → `Error: Test timed out in
  5000ms` (7 725 ms). Los mismos dos archivos corridos solos, en el mismo host cargado, pasaban:
  2 350 ms y 3 789 ms. Un guard que cambia de veredicto según quién más esté corriendo en la
  máquina no está midiendo el replay ni la ráfaga.
- **Cambio 1: `replay` se mide en CPU.** El test envuelve ahora la llamada con
  `process.cpuUsage()` y suma `user + system`. Se conservan las tres afirmaciones que sí son del
  simulador (`steps === 150_000`, `time ≈ 600`, `frames.length === TELEMETRY_CAPACITY`), el nombre
  del test dice qué mide ahora, y el umbral sigue siendo **3 000 ms**, sin tocarlo: cambió la
  unidad, no el presupuesto.
- **Cambio 2: la propiedad de la ráfaga afirma una vez por eje.** Los mismos 30 000 samples
  (300 s a 0,01 s) se recorren juntando la peor desviación de cada eje y se afirman tres veces en
  vez de 90 000. El conjunto de muestras, `bound`, `components` y la tolerancia de `1e-12`
  quedaron iguales, y no se agregó `testTimeout`. El archivo pasó de agotar los 5 000 ms a 9 tests
  en **184 ms**, y la aserción era casi todo el costo: medir 90 000 veces una propiedad que es
  sobre el peor caso no agrega nada que la peor desviación no diga.
- **Costo medido y margen.** Con la medición nueva, el replay de diez minutos costó
  **0,68 / 0,78 / 0,84 s** de CPU en tres corridas con el host en load average 26,6, y entre
  **0,59 y 1,66 s** a lo largo de diez corridas con el host entre load average 1,6 y 66. Contra el
  presupuesto de 3 000 ms eso es un margen de **1,8x a 5x**. M1 se sigue cumpliendo: 0,35 s de
  reloj de pared en un host quieto. El comentario del test dice las dos cosas que un lector
  necesita: el criterio, "diez minutos en menos de un segundo", y por qué el presupuesto es
  3 000 ms y no 1 000 —la lectura es por proceso y no por replay, así que 1 660 ms de CPU ya se
  observaron con el simulador sano y un segundo fallaría una implementación correcta—, que es lo
  que pidió T9.
- **Por qué la CPU es la medida honesta de M1.** M1 pide que el simulador *haga* diez minutos de
  vuelo en menos de un segundo, no que el sistema operativo le conceda un segundo seguido de CPU.
  El reloj de pared suma las dos cosas, y por eso un host con veinte procesos adelante reporta
  4,4 s de un trabajo que costó 0,8 s: ese guard estaba midiendo la cola del scheduler. El tiempo
  de CPU cuenta lo que el proceso gastó y no lo que esperó, que es el cociente entre trabajo y
  presupuesto que el criterio enuncia. Lo que sí arrastra es el resto del trabajo del mismo
  proceso: el colector que el replay provoca, y cualquier otro archivo que Vitest tenga corriendo
  en ese worker, porque `process.cpuUsage()` mide el proceso entero.
- **Los guards siguen mordiendo, con una salvedad medida.** Sonda desechable (no commiteada, ya
  revertida, sin tocar `src/`): una atmósfera cuyo `windAt` quema un bucle de senos agrega trabajo
  por paso, que es el único costo que un test puede agregar sin editar el core. Calibrada a
  **4,00x** el costo del paso en la misma corrida (589 ms → 2 416 ms, 4,10x) con el host en el
  extremo bajo del rango de carga, el guard **no** cruza. En el extremo alto sí: con el host en
  load average 26, la misma sonda llevó el replay a **3 068 / 3 645 / 3 904 ms** y el guard quedó
  rojo contra los 3 000 ms.
  Eso no se explica por la espera: el tiempo de CPU no cuenta lo que el proceso pasó en la cola
  del scheduler, así que la carga del host no lo infla *por esperar*. Lo que sí lo infla es el
  trabajo que comparte el proceso —el colector y los otros archivos que Vitest tenga en el mismo
  worker—, que entra en la misma lectura. La corrida de verificación independiente de este guard
  midió **4 273 ms** contra el presupuesto de 3 000 y falló; desde ese número no hay forma de
  separar el replay del resto del worker, y eso es exactamente la limitación, dicha sin
  maquillaje: la CPU es mucho menos sensible que el reloj de pared a un host cargado, y no es
  inmune al trabajo que se ejecuta en el mismo proceso.
- **Qué se puede y qué no se puede concluir de la sonda.** La regresión que el criterio nombra
  —devolver el trabajo derivado al paso, **4,1–5,5 s de CPU**— siempre cruza, con cualquier carga.
  Una de 4x no: queda a 2 416 ms en un host tranquilo, y solo cruza cuando la lectura arrastra
  trabajo del proceso, como en los 3 068–3 904 ms con load average 26. Bajar el umbral no
  reinstala el defecto que esta tarea cierra —el tiempo de CPU no espera—, pero lo acercaría a esa
  inflación por proceso, que ya llegó al presupuesto en una corrida observada; por eso los números
  quedan registrados y la decisión es del padre, no del worker.
- **Verificación**: `npx tsc --noEmit` limpio; `npx vitest run` **verde dos veces seguidas**
  (207 tests, 2,80 s y 3,64 s) y `npx vitest run tests/unit/replay.test.ts
  tests/unit/atmosphere.test.ts` verde (16 tests, 671 ms y 184 ms). Ningún archivo de `src/**`
  modificado y ningún número de física del documento tocado.
- **Cierre de la revisión nativa de `6479e9a` (R2-001, R2-002, R2-003).** Las tres eran
  correcciones de lo que las palabras afirman, no del comportamiento, y se cerraron sin tocar
  física ni umbrales. R2-001: el comentario del test decía que la lectura era "los pasos del replay
  más el colector que provocan"; ahora dice lo que es —tiempo de CPU del proceso entero— y su
  límite real, que otro archivo en el mismo worker entra en el número. R2-002: se restauró en ese
  comentario la razón por la que el presupuesto es 3 000 ms y no el segundo del criterio, que se
  había perdido al reescribirlo; el criterio y su margen vuelven a leerse juntos. R2-003: el
  párrafo de la salvedad ya no atribuye a "la carga" un cruce que el tiempo de CPU no puede
  explicar por espera; el cruce de la sonda a load average 26 y el fallo de **4 273 ms** del
  verificador quedan atribuidos al trabajo que comparte el proceso, que es la limitación real y
  queda dicha como tal. `npx tsc --noEmit` limpio y `npx vitest run` verde (207 tests, 2,79 s y
  2,23 s en dos corridas); el diff toca solo líneas de comentario y de prosa, ninguna línea
  ejecutable.

**T6d → calibración lateral-direccional conjunta** (delegado al escritor; el commit lo hace el
padre, por eso su columna Commit queda en `—`). El juego lateral quedó cerrado y medido:

- **El conjunto.** `cnBetaPerRad` **0.09** (era 0.06), `yawDampingPerRad` **−0.108** (era −0.6),
  `clBetaPerRad` **−0.09** (era −0.05); `rollDampingPerRad` −0.45 y `pitchDampingPerRad` −6 no se
  movieron. `Cn_δr` (0.0615) y `Cl_δa` (0.1664) siguen derivados de la geometría y no cambiaron,
  y no se agregó ninguna clave nueva al archivo de datos. La relación entre amortiguamiento de
  guiñada y estabilidad de guiñada pasó de **10:1 a 1,2:1**, que es el rango que un avión ligero
  lleva: era la causa medida del resbalamiento de 7,9°, porque un viraje sostenido sólo podía
  equilibrar ese cociente resbalando.
- **El escenario de viraje dejó de ser un guion.** Con el juego coherente, el alerón en un cuarto
  fijo del recorrido ya no sostiene 30° de banco: su momento de alabeo estable es lo que equilibra
  `Cl_β·β` en el viraje, así que una fracción elegida a mano sólo sostiene el banco a un
  resbalamiento en particular. El cuarto de alerón del escenario viejo era parte del equilibrio
  del juego viejo, no una propiedad del avión. Barrido de 198 combinaciones con ese stick fijo:
  ninguna sostuvo el banco en 29–32° con resbalamiento 1–3° y radio 30–32 m. `measureTurn` vuela
  ahora como un piloto (alerón proporcional con integral sobre el banco, elevador con integral
  sobre el régimen de ascenso), y el comentario del test explica por qué.
- **Un objetivo provisional inventado estaba mal, y se corrigió en vez de maquillarse.** El primer
  objetivo provisional de espiral era 25° de banco a los 10 s. La medición mostró que cumplirlo
  exige `Cl_β ≈ −0.01`, es decir ningún efecto diédrico, contra el −0.05 que una nota anterior de
  §8 ya llamaba demasiado débil para un ala alta. El dueño lo reemplazó por **3–12° a los 10 s,
  con el banco decreciendo y sin pasar nunca el de entrada**, que es lo que hace un avión estable
  soltado en banco.
- **Las dos opciones medidas, y por qué ganó la A.** A = `{clBeta −0.09, cnBeta 0.09, cnR −0.108}`:
  resbalamiento 1.13°, radio 31.81 m, espiral 6.4°, alabeo 60.9 °/s. B =
  `{clBeta −0.01, cnBeta 0.09, cnR −0.11}`: resbalamiento 1.16°, radio 31.65 m, espiral 20.3°,
  alabeo 67.9 °/s. B cumplía las cuatro bandas inventadas pero sólo recortando el efecto diédrico
  cinco veces, o sea ajustando contra un número y no contra un avión; se eligió A y se movió el
  objetivo.
- **Medido, contra los objetivos provisionales**: viraje de 30° a crucero con banco 30.56°,
  13.322 m/s y **1.133° de resbalamiento** sobre un **radio de 31.811 m** (coordinado 30.655 m,
  3.8 % de diferencia), círculo de 15.00 s contra 14.46 s, con la altura variando 0.129 m; espiral
  desde 30.000° de banco: **6.367° a los 10 s**, peor subida entre muestras 0.0000°, 3.03 m
  perdidos, 13.71 m/s al final; alabeo **60.91 °/s** medios hasta 30° en **0.496 s**, y 68 °/s
  cuando el ala llega a la vertical (medido en el core, no afirmado por el escenario, que deja de
  medir a los 30°), con la banda del test (60–72 °/s, 0.45–0.53 s) intacta. Los otros renglones de §8
  no se movieron: ningún coeficiente lateral entra en la fuerza longitudinal, en el recorte ni en
  el modelo de empuje.
- **Un número que apareció de paso y queda dicho.** §7.3 predice 5.7 s para el 360° con aritmética
  sobre las dos tasas; integrando el ángulo de alabeo del modelo a lo largo de un alabeo sostenido
  dan **3.68 s** (4.07 s con el juego viejo), porque la tasa crece con la velocidad que cuesta el
  alabeo. Es de A11, no de T6d: se anotó en §8 nota 3 y no se tocó el objetivo.
- **Rojo y verde, observados.** Rojo contra los coeficientes viejos, con los tests ya escritos:
  `tests/scenario/bank.test.ts` → `expected 7.768954845945947 to be less than 3` (resbalamiento
  7.77° contra la banda 1–3°); `tests/scenario/spiral.test.ts` → `expected
  0.01956235425408028 to be greater than 3` (banco 0.02° a los 10 s contra la banda 3–12°).
  Verde con el juego nuevo: 7 tests en los dos archivos de escenario. `npx tsc --noEmit` limpio y
  `npx vitest run` **210 tests verdes** (18 archivos).
- **Advertencia que va en todos los artefactos.** Los objetivos 31 m, 1.0–3.0° y 3–12° son
  **provisionales e inventados**, no medidos: la calibración vale lo que valgan ellos y se
  reabre con las mediciones de §7.4 (círculo cronometrado, bola centrada o no, y qué hace el
  banco al soltar los sticks).

**T11 — la tabla de sign-off, medida en el momento de imprimirla** (route `worker`; el commit es
del padre, por eso su columna Commit queda en `—`). El dueño juzga M0 comparando este modelo con
su Ranger en el aire, y hasta ahora los números de §7 sólo se veían leyendo aserciones dentro de
la suite.

- **Qué mide.** `npm run sign-off` imprime una fila por ítem de §7 (7.1–7.8) con la maniobra en
  una línea, el número que el modelo predice, la banda que §7 declara y `PASS`/`MISS` contra ella.
  Cada número sale de volar el modelo por el arnés de escenarios (`tests/scenario/harness.ts`) en
  el momento de imprimir: nada se copia de la prosa del documento. Medido hoy: 7.1 `0.00000 m` y
  `0.00000 m/s` (PASS); 7.2 `1.89 m/s` a `13.47 m/s`, 100 m en `52.9 s` (PASS); 7.3 `3.28 s` por
  vuelta (MISS, ver abajo); 7.4 `1.13°` de resbalamiento sobre `31.81 m` de radio, `15.00 s` por
  vuelta y espiral `6.37°` a los 10 s (PASS); 7.5 `9.37 : 1` a `8.97 m/s`, y `7.48 : 1` manos
  fuera (PASS); 7.6 `5.68 m/s` (PASS); 7.7 `15.70 m/s` (PASS).
- **Qué no hace, a propósito.** No es un guardián: sale con 0 aunque haya filas en `MISS`, no
  escribe archivos en el repositorio y no toca `src/**`. No afirma que el modelo sea correcto: el
  `PASS` sólo dice que el número medido cae dentro de la banda que §7 declara, y la comparación
  con el avión real sigue siendo la del dueño. No mide 7.8: v1 no tiene contacto con el suelo,
  ruedas ni fricción, así que esa fila imprime `NOT MEASURABLE YET — takeoff needs the ground
  model (T6c)` en vez de inventar un despegue; **7.8 espera a T6c**, que es el modelo de suelo.
  Tampoco corrige los objetivos provisionales de §7.3 y §7.4: los marca `prov.` y los deja como
  están hasta que lleguen las mediciones del dueño.
- **7.3 en `MISS` es la respuesta honesta.** La banda `5.4–5.9 s` de §7.3 es aritmética sobre dos
  tasas de alabeo; integrando el ángulo de alabeo del modelo a lo largo de un alabeo sostenido dan
  `3.28 s` (integrando la tasa de alabeo del cuerpo, `4.01 s`). §8 nota 3 ya registra esa
  diferencia y la deja en manos de A11 —la autoridad del alerón—, no de T6d, y el renglón va
  marcado `prov.` porque su objetivo lo es. El `MISS` es exactamente la información que el dueño
  lleva al campo, y por eso el comando no lo trata como un fallo.
- **Cómo corre sin agregar dependencias.** `node` no puede importar `src/**` (imports sin
  extensión), así que la tabla corre por vitest con una segunda config,
  `vitest.sign-off.config.ts`, que incluye sólo `tools/sign-off/report.test.ts`, y `package.json`
  gana `"sign-off": "vitest run --config vitest.sign-off.config.ts"`. La suite normal
  (`vitest.config.ts`, `tests/**`) no levanta el informe, así que `npm test` sigue reportando los
  mismos 210 tests en 18 archivos.
- **Lo que el informe le debe a la suite.** Como cada escenario registra su `describe` al
  importarse y los archivos no exportan sus mediciones, el informe repite cada medición y paga la
  duplicación con tests de acuerdo: cada número impreso se afirma contra la banda que el escenario
  real afirma, de modo que si el informe se separa de la suite falla ahí en vez de imprimir una
  respuesta equivocada con confianza. Así se cumple lo que la tarea pedía en lugar de un rojo: no
  hay comportamiento nuevo que hacer fallar primero, y la prueba es que las siete filas medidas
  caen dentro del mundo de las aserciones —el único `MISS` es el de §7.3, cuya banda ningún
  escenario afirma—.
- **Un detalle de método, para que nadie lo lea como un número más.** El 360° se integra sobre el
  ángulo de alabeo del cuerpo tomado del cuaternion de actitud y no sobre `bankAngleOf`, porque
  pasado el vertical el `atan2` del eje del ala deja de ser un ángulo de alabeo —el propio arnés
  lo advierte y el escenario de alabeo por eso sólo muestrea por debajo de 30°—.
- **Verificación**: `npm run sign-off` imprime la tabla y sale con 0; `npx tsc --noEmit` limpio;
  `npm test` 210 tests verdes (18 archivos). Ningún archivo de `src/**` ni de `tests/**` tocado.

**T12 — el número de §7.3, medido con la definición del dueño y con la banda de §3** (route
`worker`; el commit es del padre, por eso su columna Commit queda en `—`). El informe de T11
imprimió tres cifras distintas para la misma vuelta y no las reconcilió: la prosa de §7.3 decía
`5.7 s`, la nota 3 de §8 decía `3.7 s` y el informe medía `3.28 s` integrando la actitud y
`4.01 s` integrando la tasa del cuerpo. Ninguna de las cuatro estaba justificada.

- **La definición primero.** Lo que el dueño cronometra en el campo —desde crucero nivelado, alerón
  a tope, contar hasta que el avión dio una vuelta completa y volvió a quedar nivelado— es una
  rotación sobre el **eje longitudinal**, así que la integral de la tasa de balanceo del cuerpo
  (`p`) es el instrumento. La integración de la actitud, que T11 creía la buena, **se midió y
  falló**: la extracción es el alabeo de la descomposición Z-Y-X de Euler, que sólo es un alabeo
  mientras el cabeceo relativo se queda lejos de ±90°, y este alabeo baja la nariz 83°. Avanza 9°
  en un paso de 4 ms donde el avión giró medio grado, y en el instante en que dice 360° el avión
  lleva **262°** reales. Se queda en el informe, al lado de la buena, para que la diferencia se vea
  en vez de esconderse eligiendo el instrumento más lindo.
- **El número medido.** `4.01 s` por vuelta, es decir **`89.7 °/s`** promediados sobre el giro,
  frente a `60.9 °/s` a 30° de banco y `68 °/s` con el ala vertical. El giro no es nivelado y eso
  hay que decirlo: con el elevador en el recorte la nariz baja, el avión pierde `48 m`, pasa de
  `13.6` a `28.1 m/s` y su tasa sube hasta `139 °/s` al final de la vuelta. A crucero el avión
  tiene `60.9 °/s`, un tercio por debajo de §3, y sólo la picada lleva el promedio de la vuelta
  completa al borde inferior de la banda.
- **La banda se deriva de §3, no del modelo.** §3 ya declara `90–130 °/s`; una vuelta de 360° bajo
  esa tasa son `360/130`–`360/90` = **`2.8–4.0 s`**. Contra ella el `4.01 s` medido es **MISS por
  0.3 %**, `0.01 s` pasado el borde: no se redondea hacia adentro ni se ensancha la banda para que
  entre. La fila conserva su `prov.` porque el objetivo de §3 sigue siendo una estimación del autor,
  no una medición del dueño.
- **Lo que se retira, con nombre y causa.** El `5.7 s` de §7.3 (banda `5.4–5.9 s`) era aritmética
  sobre la tasa de banco pequeño — 360° entre los `61–68 °/s` que el avión tiene antes de que la
  vuelta gane velocidad —; el `3.7 s` de §8 nota 3 y el `3.28 s` del informe son el mismo
  instrumento de actitud, que hoy mide `3.28 s` y deja de medir un alabeo en cuanto la nariz baja
  83°. Ninguno de los dos era una medición de la vuelta que el dueño cronometra. §7.3 y §8 nota 3
  se reescribieron con el número, el método, la definición, la banda y su ancla, y con una frase
  que retira las cifras viejas; la frase de nota 3 que decía «68 °/s sustained» ahora dice que son
  `68 °/s` con el ala vertical y que la tasa sigue subiendo con la picada, que es lo que de verdad
  pasa.
- **`tools/` entra en el typecheck.** El `include` de `tsconfig.json` cubría `src`, `tests` y
  `vitest.config.ts`, así que `npx tsc --noEmit` no miraba el informe que T11 commiteó. Ahora
  incluye `tools` y `vitest.sign-off.config.ts`: se comprobó metiendo un error de tipo deliberado
  en `tools/sign-off/report.test.ts` (`error TS2339` en la línea 600) y revirtiéndolo. Un chequeo
  que ignora el código nuevo es el mismo problema que un número que nadie midió.
- **Rojo y verde, observados.** Rojo con las aserciones nuevas sobre el informe viejo: `expected
  3.276 to be greater than 3.9` (la cifra impresa era la de la actitud) y `expected '5.4–5.9 s ·
  prov.' to be '2.8–4.0 s · prov.'` (la banda retirada). Verde con la integración del cuerpo y la
  banda derivada de §3: `npm run sign-off` 14 tests verdes e imprime `7.3 … tasa del cuerpo
  integrada, 4.01 s · 89.7 °/s medios | 2.8–4.0 s · prov. | MISS`.
- **Verificación**: `npm run sign-off` imprime la tabla y sale con 0; `npx tsc --noEmit` limpio y
  cubriendo `tools/`; `npm test` 210 tests verdes (18 archivos, igual que en T11: la suite normal
  no levanta el informe). Ningún archivo de `src/**` tocado.

**T6c, slice 1 de 2 — el plano, las tres ruedas y la prueba de que nada en el aire se movió**
(route `worker`; el commit es del padre, por eso la columna Commit de la fila T6c queda en `—`).
El dueño eligió el modelo mínimo honesto: un plano infinito, tres ruedas rígidas con fricción de
rodadura, frenos en las principales y la rueda de morro mandada por el timón. Sin suspensión, sin
compliance de neumático, sin daño y sin modelo de vuelco: si una entrada mal dada lo da vuelta, se
da vuelta y nada se rompe. Esta slice entrega el contacto y sus pruebas; la slice 2 (despegue,
aterrizaje, rodadura, los números de §7.8 y el documento de calibración) no entra.

- **Contacto por impulso, no por resorte.** Un resorte rígido es como un juego consigue una rueda;
  también es como consigue una rueda que se hunde y vibra, y nada de eso se puede comparar contra
  la pista del dueño. Cada paso resuelve el contacto en **velocidad**, antes de que el paso
  semi-implícito la lleve a una posición: el impulso normal es **unilateral** (sólo empuja, nunca
  tira, y una rueda sin carga no tiene fricción porque el tope es `μ · N`), la restitución es
  cero, y la tasa de aproximación permitida es `altura / dt`, así que el punto termina *sobre* el
  plano y nunca debajo. No hay penetración que reparar después, que es lo que significa "rígida".
  Los tres contactos coplanares acoplan cabeceo y alabeo, así que los impulsos se barren 30 veces
  (Gauss-Seidel) con el impulso *acumulado* recortado a ≥ 0 — recortar sólo el incremento deja que
  cada rueda se quede con lo que otra ya se llevó y las pasadas bombean momento a un avión en
  reposo; se midió, y era el primer defecto: 15.7 N de carga total sobre un peso de 10.7 N.
- **Geometría y parámetros** (grupo `gear`, `estimated`, con la `assumption` que dice de dónde
  sale cada rango): ejes principales **0.094 m detrás del CG**, morro **0.456 m adelante**
  (batalla 0.550 m, 58 % de los 0.947 m de largo contra el 63 % del Cessna 152), semi-vía
  **0.128 m** (trocha 0.256 m = 21 % de la envergadura, la razón del 152), radio de rueda
  **0.028 m**, eje **0.105 m bajo el CG** (CG a 0.133 m del piso), `μ` **0.6**, resistencia a la
  rodadura **0.03**, freno **0.040 N·m** por rueda principal (1.43 N en el parche, bajo los 2.66 N
  que la goma aguanta en reposo: frena el freno, no el agarre; el morro no lleva freno, como en
  cualquier triciclo) y tope de dirección **0.35 rad = 20°**. Lo derivable no se escribe: `wheelbase`
  sale de los dos brazos en `aircraft.ts`, y los puntos de contacto, la altura de reposo y el
  reparto estático salen en `ground.ts`.
- **Medido, con las tolerancias declaradas en el test**: en reposo diez segundos derivan
  **7.7e-13 m** de posición y **0 rad** de actitud, sin hundirse ni vibrar; las tres cargas son
  **4.431179 / 4.431179 / 1.826890 N**, suman el peso (10.689248 N) y dejan **17.09 %** en el
  morro, que es el reparto que impone el fulcro del CG sobre la batalla (y el mismo del 152). Un
  descenso de medio metro llega al contacto a **2.94 m/s** —la caída libre ideal desde 0.5 m son
  3.13 m/s, y el solver engancha un paso antes de tocar— y se absorbe en un solo paso con un pico
  de carga total de **617 N** (287.202 N por rueda principal y 42.797 N en el morro), es decir un
  impulso de **2.47 N·s**, sin penetrar (5.9e-12 m) y sin rebotar. Frenado desde 6 m/s: **5.968 m** hasta parar; sin frenos
  el mismo avión recorre **43.208 m** en la misma ventana y todavía va a 1.54 m/s. Dirección: medio
  segundo de pedal a tope desde 5 m/s gira el morro **0.4273 rad (24.5°)** con el ala a nivel y el
  radio cinemático que da la geometría, `b / tan δ` = **1.25 m**; el signo positivo (morro a la
  derecha) es el mismo que `Cn_δr` en `forces.ts`, y el test lo ancla contra
  `stabilityDerivatives(aircraft).rudderYawPerRad > 0`.
- **Sin penetración, con tolerancia dicha**: 1e-15 m rodando derecho, 6e-12 m en el descenso de
  medio metro, 7.7e-13 m en un lazo de tierra a pedal a tope, y **7.1e-5 m** con el elevador a tope
  desde 7 m/s y 0.8 de gas, que es el peor caso conocido: el avión todavía está sobre las ruedas
  cuando una principal baja más, a los 0.79 s, y se va al aire a los 1.9 s — ése es el error de
  segundo orden del integrador en un paso de 4 ms, no una compresión de resorte. La tolerancia
  declarada es **1e-4 m** (0.4 % del radio de la rueda), 1.4x el peor caso medido, y el barrido del
  test la ancla con esa fila.
- **La prueba no negociable**: `git archive 6c79c1a` a un directorio fuera del worktree, el mismo
  arnés de sondas contra los dos árboles (caída libre en vacío, recorte, nivel a 50 % 30 s, ascenso
  60 s, planeo 40 s desde 50 m y desde 400 m, banco, alabeo, tirón y un replay de 60 s con guion),
  y `diff` sobre los estados finales a 17 dígitos. **Una sola línea difiere**: el planeo de 40 s
  desde 50 m. Todo lo demás es idéntico bit a bit, y el planeo de 400 m da exactamente los mismos
  números que el de 50 m corrido 350 m en `z` — que es la prueba de que la física del aire no se
  movió. El costo tampoco: 150 000 pasos en el aire cuestan **429/409, 399/418, 408/408 ms** en el
  árbol base contra este, indistinguible; un paso *con* ruedas cuesta **27–33 µs** porque barre 30
  veces (20 000 pasos por corrida en este host; el verificador independiente midió 38–46 µs en el
  suyo), y por eso el camino aéreo se rechaza con una comparación (la distancia del CG al plano contra el
  alcance del tren) antes de tocar ninguna rueda.
- **Hallazgo abierto, y es del dueño del plan, no del worker.** Dos mediciones que ya existían
  **vuelan dentro del suelo** y ahora aterrizan: el planeo de `tests/scenario/glide.test.ts` baja
  72 m desde los 50 m a los que lo pone `tests/scenario/harness.ts` y toca tierra a los ~25 s, con
  lo que su ventana de medición queda rodando (razón de planeo `-2.5e17`); y el replay de diez
  minutos de `tests/unit/replay.test.ts` sale de vuelo nivelado, se banquea y desciende hasta el
  plano, donde pasa el resto de los 600 s rodando a 27–33 µs por paso: **4 538 ms de CPU contra el
  presupuesto de 3 000**. `npm run sign-off` hereda el primero a través de la misma medición (7.5
  en rojo). Son 229/231 en la suite, y los dos rojos son exactamente esos dos. La corrección mínima
  es de una línea por archivo y está **verificada en una copia de scratch**: `-50` → `-400` en
  `tests/scenario/harness.ts` (arregla el planeo y el informe) y `-50` → `-4000` en
  `tests/unit/replay.test.ts` (el descenso real medido en 600 s es 2 921 m), con lo que la suite
  queda **231/231** y el informe **14/14** imprimiendo los mismos números de 7.5. No se aplicó
  porque esos tres archivos no están en la superficie de edición de esta unidad.
- **Aprendizaje que costó un defecto**: el primer solver cruzaba las tasas del cuerpo con los
  offsets en el mundo. Invisible mientras el avión va derecho —todo lo que se probaba era
  identidad— y roto en cuanto gira: el impulso normal dejaba de satisfacer la restricción y un
  lazo de tierra metía una rueda 12 cm bajo el plano. El tensor de inercia y los offsets viven en
  el cuerpo, así que el solver entero trabaja ahí y sólo la altura contra el plano es una pregunta
  del mundo: se rota "arriba" al cuerpo para la normal y el resultado se rota de vuelta.
- **Verificación**: `npx tsc --noEmit` limpio; `npx vitest run tests/unit/ground.test.ts` 16
  tests verdes; `npm test` 229/231, con los dos rojos de arriba y su causa medida;
  `npm run sign-off` 13/14 por el mismo motivo, 7.5 heredando el planeo que aterriza.

**T6c, cierre del hallazgo de suelo: las dos líneas de altitud inicial** (route `worker`; el
commit es del padre). Se aplicaron las dos correcciones de una línea que la slice 1 había dejado
medidas y sin tocar, porque sus archivos no estaban en su superficie de edición:

- **`tests/scenario/harness.ts:73`**: la altitud inicial de `trimmedState` pasa de `-50` a `-400`.
  Es el estado de arranque de todos los escenarios y del informe, así que ahora el planeo de
  `glide.test.ts` (72 m de descenso) tiene aire debajo para toda su ventana en vez de tocar tierra
  a los ~25 s y medir rodadura. **`tests/unit/replay.test.ts:42`**: la del replay de diez minutos
  pasa de `-50` a `-4000`, por encima de los 2 921 m que ese guion desciende; a `-50` el avión
  rodaba el resto de los 600 s a 27–33 µs por paso. Un comentario en cada línea dice por qué, y la
  física no se movió: la atmósfera es quieta y de densidad constante, así que la altitud no entra
  en ninguna fuerza y lo único que cambió es el espacio disponible para descender.
- **Medido**: rojo observado antes del cambio en `tests/scenario/glide.test.ts` con los dos
  archivos solos — `expected -251300715115769300 to be greater than 7.2` —; verde después.
  `npx tsc --noEmit` limpio; `npx vitest run` **231/231 en 19 archivos**; `npm run sign-off`
  **14/14** con 7.5 imprimiendo **9.37 : 1 a 8.97 m/s, 0.95 m/s de descenso y 7.48 : 1 manos
  fuera**, idéntico a antes, y el resto de las filas iguales salvo el único `MISS` conocido de 7.3.
  Ningún renglón de §8 se movió y `src/**` y `docs/**` no se tocaron: el diff son dos líneas de
  código y sus comentarios.

**T6c, reconciliación con la verificación independiente: tres cifras y un caso que faltaba**
(route `worker`; el commit es del padre). El verificador reprodujo los seis reclamos de la slice 1
—231/231, 14/14, el diferencial de una línea, el reparto 4.431179/4.431179/1.826890 N sumando el
peso y el 17.09 % en el morro— y discrepó en tres números escritos, además de medir un caso que
ningún test fijaba. Los tres se re-midieron en un arnés de scratch fuera del worktree, contra el
mismo código: no se movió física, coeficiente, tolerancia, barrido ni banda de aserción.

- **La penetración peor, medida más duro de lo que la medimos nosotros.** Con **elevador a tope,
  0.8 de gas, desde 7 m/s durante 5 s**, el punto de contacto más bajo llega a **-7.148845e-5 m** a
  los 0.792 s, todavía sobre las ruedas: el avión se va al aire a los 1.900 s. El `4.8e-5 m` que
  decían el comentario de `ground.ts` y la entrada de la slice 1 no era el peor caso, era el de un
  elevador suave. Sigue dentro de la tolerancia declarada, así que no cambia comportamiento, pero
  el margen es **1.4x y no 2x** y ahora está dicho así. La fila nueva del barrido
  (`full elevator at 0.8 throttle, lifting off`) lo ancla contra el mismo `PENETRATION_TOLERANCE_M`
  de `1e-4 m`; los otros cinco corners miden 1e-15, 6e-12, 7.7e-13 y 6.8e-14 m, o sea que la fila
  nueva es la única que ejercita la tolerancia de verdad.
- **El impulso de aterrizaje, una sola medición coherente.** Medio metro de caída sobre la altura de
  reposo, caída libre, llega al contacto a **2.937 m/s** —los 3.13 m/s son la caída libre ideal
  `sqrt(2gh)` desde 0.5 m, y el solver engancha un paso antes de tocar— y se absorbe en **un paso**
  con un pico de carga total de **617.202 N** (287.202 N en cada principal y 42.797 N en el morro),
  que sobre `dt = 4 ms` es un impulso de **2.468807 N·s**. Los 853 N no se reproducen con ningún
  recuento: caso, pico e impulso son ahora la misma medición, y la carga vuelve al peso en el paso
  siguiente (primer reposo a los 0.324 s).
- **El costo del paso con ruedas, con el método dicho.** 20 000 pasos por corrida, cinco corridas
  (en reposo con la palanca centrada y rodando a 5 m/s con pedal y gas): **27.1–32.6 µs**. El
  verificador midió **38–46 µs** en su host, así que la cifra honesta es decenas de microsegundos y
  lo de acá es el extremo bajo, no un valor único. El paso en el aire, 200 000 por corrida, cuesta
  **1.08–1.25 µs**, porque el rechazo aéreo lo deja sin un solo barrido: ése es el punto que la
  corrección tenía que conservar y conserva. Queda una mención de los `~25 µs` en
  `tests/unit/replay.test.ts:44`, fuera de la superficie de esta unidad; el número correcto es
  `27–33 µs` y no cambia el argumento de esa línea.
- **Verificación**: `npx tsc --noEmit` limpio; `npx vitest run tests/unit/ground.test.ts` **16
  tests verdes** (mismo conteo que antes: el caso nuevo es una fila del barrido existente, no un
  test más); `npx vitest run` **231/231**; `npm run sign-off` **14/14** con las mismas filas. En
  `src/**` sólo se tocaron comentarios, y el diff de esta unidad son dos comentarios, una fila de
  barrido y su docblock, y esta prosa.

**T6c, slice 2 de 2 — el despegue, el aterrizaje y la rodadura medidos, y §7.8 deja de ser
"no medible todavía"** (route `worker`; el commit es del padre, por eso la fila T6c sigue con `—`
en Commit). La slice 1 entregó el plano, las tres ruedas y la prueba de que nada en el aire se
movió; ésta entrega los escenarios que vuelan con las ruedas puestas y los números que el
documento de calibración estaba esperando. Nada de `src/**`, `tests/**` ni `tools/` se toca acá:
la unidad es el documento.

- **Qué mide.** `tests/scenario/takeoff.test.ts` (a fondo desde el reposo, elevador centrado hasta
  la rotación a 8.36 m/s y medio elevador desde ahí, más el barrido de elevador y el despegue
  manos fuera), `landing.test.ts` (aproximación de mejor planeo al 0.7, motor corto, flare a 1 m
  al 0.85, freno a fondo desde el toque) y `rollout.test.ts` (taxi a 3 m/s, aceleración a fondo
  hasta 10 m/s, frenadas desde 3, 6 y 8 m/s, centrado de pista, corrección de una desviación
  declarada y radio mínimo de giro), más el presupuesto propio del replay con ruedas en
  `tests/unit/replay.test.ts`. Todos vuelan las palancas que vuela un piloto, y todas las bandas
  son derivadas y provisionales.
- **El despegue falla su propia banda, y ése es el valor del ítem.** Carrera **27.4330 m**,
  **3.184 s**, se va a **13.4413 m/s** con **3.6515°** de nariz arriba, y cinco segundos después
  sube **+1.7778 m/s** a 10.5143 m/s, 2.93 m/s más lento que en el momento de irse. Las bandas
  derivadas son 6.075–7.600 m de carrera, 8.36–9.09 m/s de velocidad, 1.303–1.477 s de tiempo y
  7.41–9.33° de actitud: **13.44 m/s es 1.85 × la pérdida de 7.27 m/s y 48 % sobre el tope de su
  banda**, la carrera es **3.6 × el tope**, y la actitud queda **3.8° por debajo** del piso. El
  avión se va por velocidad, no por actitud. La rueda de nariz levanta primero, a 13.1098 m/s y
  24.4568 m, 0.33 m/s antes que las principales. Barrido de elevador: 0.2 → 41.4815 m, 4.184 s,
  14.5145 m/s, 2.2939°; 1.0 → 18.4697 m, 2.488 s, 12.1784 m/s, 5.7001°. Manos fuera se va solo a
  0.9 de gas o más (110.1089 m en 8.932 s; 74.6541 m en 6.384 s a fondo) y no se va a 0.5 ni 0.8
  dentro de 60 s: es el mismo `Cm0` positivo que S9 necesita para volar nivelado manos fuera,
  visto desde el piso.
- **La diagnosis, localizada en el elevador.** La cadena de empuje de §4 evaluada a los 13.44 m/s
  a los que el modelo realmente se va predice **29.129 m** contra los **27.433 m** medidos, 6 %:
  empuje, masa y neumáticos están haciendo su trabajo, y no son A9, ni A12, ni la rodadura. Lo que
  no llega es la cola: a tope sostiene sólo **5.70°** de actitud a 12.18 m/s y el ala llega a
  **CL 0.54–0.70 de 1.3**, así que se va en cuanto el ala puede. Quedan dos candidatos y los
  separa el cronómetro del dueño en la pista: **la autoridad de elevador de A11** o **el throw de
  10 mm del low rate** que él vuela. Si su Ranger rota con 10 mm, el throw está bien y A11 es
  demasiado débil; si necesita más recorrido, el número que se mueve es el throw. No se toca
  ninguno de los dos.
- **El aterrizaje cumple sus bandas provisionales, con la comparación que las hace valer.**
  Aproximación 8.9640 m/s con 0.9162 m/s de descenso, flare de 1.52 s, toque a **0.4446 m/s**,
  **8.3425 m/s** y **6.0673°** de nariz arriba, y **11.3081 m** desde el toque hasta parar. Sin
  rebote: rebote máximo 4.167e-6 m. La misma aproximación volada hasta el piso sin flare toca a
  0.9775 m/s, 8.9805 m/s y 1.3808° y rueda 12.6759 m, o sea que el flare deja el hundimiento en
  **0.455×**. Las bandas — 0–1.0 m/s, 7.27–8.966 m/s, 6.33 ± 2° y 8.89–13.34 m — se cumplen las
  cuatro, y la calle de frenada es **0.98 ×** los 11.538 m a los que escala la parada de 6 m/s por
  (8.34/6)².
- **La rodadura, y lo que el modelo no tiene.** Aceleración de 3 a 10 m/s en **9.2189 m** y
  **1.328 s**; paradas de **1.5250 m** desde 3 m/s, **5.9685 m** desde 6 m/s — idéntica a los
  5.968 m del test de contacto de la slice 1, dos escenarios independientes midiendo el mismo
  freno — y 10.3676 m desde 8 m/s. Con el pedal centrado deriva **4.1e-15 m** en 8 s a 3 m/s, que
  no es un resultado de dirección sino la ausencia de uno: **el modelo no tiene asimetría de
  empuje, ni P-factor, ni viento cruzado**, así que el taxi del dueño no va a ser así de prolijo.
  Corregir una desviación declarada de 0.2 m y 3° de rumbo pide un pico de **0.4785** de pedal a 3
  y a 8 m/s, termina a 3 µm y sobrecorrige 0.208 m y 0.233 m. El giro más cerrado con la rueda de
  nariz es **1.5097 m** a 1.5 y 2 m/s, +0.2 % del `wheelbase/tan(20°) = 1.5067 m` del varillaje, y
  se abre cuando el que limita es el neumático: 2.0870 m a 3 m/s y 5.3633 m a 5 m/s. Las alas no se
  apartan 1° del nivel.
- **Presupuesto del replay con ruedas: 18 000 ms, y con eso cierra R3-002.** Diez minutos de taxi,
  150 000 pasos y 2 243 m cuestan **6 620–7 375 ms** de CPU solos y **10 297–10 673 ms** con la
  suite en el mismo proceso, contra los 18 000 ms declarados. El presupuesto de aire, 3 000 ms,
  falla ese mismo replay por **1.9×**, que es exactamente por lo que la fila tiene presupuesto
  propio en vez de heredar uno: era R3-002 de la revisión de la slice 1.
- **El documento.** §7.8 dejó de decir "not measurable yet": ahora es un ítem que se vuela —carrera
  cronometrada desde soltar hasta irse, cuánto elevador hace falta para rotar, taxi lento para
  sentir la rueda de nariz y la calle de frenada—, con la predicción del modelo y su banda en cada
  uno, el MISS dicho en voz alta, y la pregunta al dueño marcada con sus dos respuestas posibles
  (autoridad de elevador de A11 contra el throw de 10 mm). El párrafo de introducción de §7 pasó de
  "siete que se pueden volar y uno que no" a ocho, y el mapa de "Reporting back" ganó el 7.8
  apuntando a A11 y al grupo `gear`. §3 ganó las **nueve** filas que creó el ejercicio —velocidad,
  carrera, tiempo y actitud de despegue; hundimiento, velocidad, actitud y calle de aterrizaje; y
  radio de giro de la rueda de nariz—, las nueve con `ASUMIDO — provisional, no medido` y una línea
  de base, y ninguna afirmando una medición. §8 ganó **doce** filas con los números medidos y su
  veredicto, y una **nota 6** con la cadena de empuje, el barrido de elevador, la hipótesis de la
  autoridad y el presupuesto del replay; las filas de despegue dicen **not met against a provisional
  target** porque el objetivo es derivado, no medido.
- **Verificación**: `npx tsc --noEmit` limpio; `npm run sign-off` **17/17** verdes (los 14 de T12
  más los 3 de 7.8) imprimiendo las mismas filas, con 7.8 en `MISS` contra su banda provisional.
  `git diff --stat` y `git status --short` sólo muestran los dos documentos. Queda anotado, para
  quien toque `tools/`: el pie del informe todavía dice "como §3 no tiene objetivo de pista", que
  deja de ser cierto con las filas nuevas.

**T13 — el chorro de la hélice sobre la cola y la línea de empuje que no pasa por el CG**
(route `worker`; el commit es del padre, por eso su columna Commit queda en `—`). El dueño voló el
modelo y lo dijo así:

> El avión se siente muy pesado, el ranger normalmente se eleva a toda potencia en 3 metros aproximadamente

- **El presupuesto de momentos a 7.3 m/s lo explicaba, y eran dos términos ausentes.** Antes, con
  la palanca a tope y el avión rodando (α ≈ 0, donde el ala ya lleva `CL0`), el modelo hacía
  **+0.2233 N·m** en el CG: **+0.1894** del elevador y **+0.0339** de `Cm0`. La rueda de nariz pide
  **0.8100 N·m** para descargarse —`0.094 m` del eje principal por `W − L`, que a esa velocidad son
  10.689 − 2.073 N— así que estaba **3.63× corto**, y por eso el avión tenía que llegar a 11.6 m/s
  con la palanca a tope. Después: **+0.5523** del elevador (×2.916 del chorro), **+0.0476** de `Cm0`
  y **−0.1226** del empuje por encima del CG, o sea **+0.4773 N·m**, **1.70× corto**. Un término
  nuevo ayuda y el otro estorba: el chorro multiplica la palanca por 2.9 y el empuje le resta un 26 %
  de lo que ganó.
- **El chorro, derivado.** Con el empuje que el motor está haciendo en ese instante y el área del
  disco publicado, `T = 2 ρ A v_i (V + v_i)` da `v_i`; el tubo lejano va a `V + 2 v_i` y por
  continuidad su área es `A (V + v_i) / (V + 2 v_i)`. Números: disco `A = 0.05067 m²` (0.254 m),
  `v_i = 8.95 m/s` con el empuje estático de 9.94 N y chorro de 17.9 m/s; a 7.3 m/s, con la descarga
  lineal que ya tiene el modelo, el empuje es 6.13 N, `v_i = 4.27 m/s`, el chorro 15.84 m/s y la
  contracción deja el tubo en 0.217 m. Contra la envergadura de 0.42 m eso sumerge **0.517** del
  estabilizador, y la presión dinámica media de la cola queda **2.92×** la de la corriente libre
  (**4.02×** si se pregunta con el empuje estático, que es el número que el diagnóstico estimó en
  2–3×). El factor no es un multiplicador: sale de `(1 − f) + f (V + 2 v_i)² / V²` con `f` del
  cociente anterior. Con el gas cerrado devuelve **exactamente 1** y no hay nada que escalar.
- **Las dos suposiciones, dichas en el archivo de datos** (grupo `slipstream`, `estimated`, y **sin
  un solo número**, porque nada de lo que necesita es un dato nuevo): la cola se lee en el campo
  lejano, que es donde está —la estación del motor más el brazo de la cola son `0.48 + 0.55 = 1.03 m`,
  **4.05 diámetros** detrás del disco, y un test lo ancla en ≥ 3— y la inmersión se promedia sobre la
  envergadura, que es un promedio por área si la sustentación del estabilizador y la potencia del
  elevador están repartidas por igual. No se modela el mismo chorro sobre el ala ni sobre el
  fuselaje, ni el giro que lleva, ni lo que un chorro axial le hace al ángulo local de la cola: el
  ala soplada es otra tarea.
- **La línea de empuje.** El brazo sale de la estación del punto de masa `motor`
  `(x 0.48, y 0, z −0.02)`, no de dos números escritos: `r × F` con `F = (T, 0, 0)` da
  `y = −0.02 T`, **−0.1226 N·m** morro abajo a 7.3 m/s —el −0.123 del diagnóstico— y solo cabeceo,
  porque el motor está en la línea de simetría. Un archivo sin estación `motor` ahora se rechaza al
  cargar: sin ella el empuje volvería al CG en silencio.
- **`Cm0` tuvo que moverse, y ése es el hallazgo de la unidad.** S9 exige volar nivelado manos fuera
  al 50 %, y el momento del chorro y el del empuje existen también ahí: `Cm0` pasa de **0.01963** a
  **0.02759** (**+41 %**) porque el requisito de recorte ahora los incluye. La consecuencia es que el
  **vuelo a motor corto no puede quedarse quieto**: con el `Cm0` viejo quedaría un residuo de
  **−0.047 N·m** en el punto de recorte, o sea 0.63° de actitud y un descenso, y S9 es spec. Los
  términos nuevos **sí** desaparecen exactamente con el gas cerrado (`tailSlipstreamFactor` devuelve
  1 con `toBe`, el momento del empuje es el vector cero y el momento aerodinámico es la fórmula del
  avión de antes al último dígito), pero el plano de recorte a motor corto se movió con `Cm0`:
  planeo manos fuera **7.48 → 7.97 : 1**, mejor planeo **9.37 → 9.36 : 1** a **8.97 → 9.07 m/s** con
  **0.95 → 0.96 m/s** de descenso. Un solo escalar no puede sostener las dos condiciones.
- **El despegue, medido otra vez.** El escenario del piloto (media palanca desde 8.36 m/s) pasa de
  **27.43 m / 3.184 s / 13.44 m/s / 3.65°** a **23.88 m / 2.916 s / 13.02 m/s / 3.93°**, con la rueda
  de nariz despegando a **12.58 m/s** y **20.70 m** en vez de 13.11 y 24.46. Con la palanca **a tope**
  desde la rotación: **13.96 m / 2.104 s / 11.21 m/s / 6.74°**, rueda de nariz a **10.43 m/s** y
  **11.05 m** (era 12.18 m/s, 18.47 m). Palanca 0.2: 41.48 → **38.08 m** a 14.32 m/s. Manos fuera:
  0.5 sigue sin irse en 60 s, **0.8 ahora sí se va** (298 m, 21.7 s, 15.12 m/s) porque `Cm0` subió,
  0.9 → 86.8 m (era 110.1) y 1.0 → 66.2 m (era 74.7).
- **Contra los 3 m del dueño, y hasta dónde llega.** 23.88 m contra 3 m: **8×**, y el modelo sigue
  yéndose a 13.02 m/s = **1.79 × la pérdida** (era 1.85×) en vez de a la pérdida. Lo que falta no es
  empuje ni ruedas: la cadena de §4 evaluada en la velocidad a la que el modelo realmente se va
  predice **25.07 m** contra 23.88 medidos, **5 %**, y la actitud de despegue sigue 3.5° por debajo
  de la banda derivada. Lo que falta es **autoridad de rotación**, y el chorro no la cerró porque
  **el mismo chorro que multiplica el elevador multiplica la rigidez de la cola**: el ángulo que la
  palanca alcanza apenas cambia. Para descargar la rueda de nariz a 7.3 m/s haría falta un factor
  **4.67** y la geometría da **2.92**; la banda que pedía el diagnóstico, 8.5–9 m/s, exige que esté
  sumergido **0.63–0.84** del estabilizador y la derivación da **0.52**, así que la rueda se descarga
  a **~10 m/s**. Con la cola entera dentro del tubo el factor a 7.3 m/s sería 4.71 y se descargaría
  **justo en la pérdida**, ~7.3 m/s: el objetivo de 8.5–9 no corresponde ni a media cola ni a la cola
  entera, sino a tres cuartas partes de ella, que no es lo que la geometría del disco contra la
  envergadura dice. Los otros dos candidatos siguen en pie y son los de A11: la efectividad del
  elevador (0.5) y el throw de 10 mm del low rate que él vuela. Y hay un tercero que esta unidad deja
  nombrado: **el ala soplada**, que es la que en un modelo así explica un despegue en 3 m.
- **Los renglones de §7 que se movieron**, medidos por el informe: **7.1** sin cambio (0.00000 m y
  0.00000 m/s, PASS). **7.2** 1.89 → **1.48 m/s** a 13.47 → **14.03 m/s**, 100 m en 52.9 → **67.6 s**:
  ahora **MISS** contra 51–54 s, porque la cola soplada recorta el ángulo de recorte y el avión vuela
  más rápido. **7.3** 4.01 → **4.03 s** (89.3 °/s), sigue MISS por 0.8 %, y la lectura por actitud
  dejó de adelantarse: ahora da 4.59 s contra los 4.03 del cuerpo, o sea dice 360° cuando el avión
  lleva 439° de vuelo real, al revés del 3.28 s de T12. Eso es del informe, no de la física del
  alabeo: la fila sigue midiendo la tasa del cuerpo. **7.4** resbalamiento
  1.13° igual, espiral 6.37 → **6.46°** a los 10 s, PASS. **7.5** mejor planeo 9.36 : 1 a 9.07 m/s y
  manos fuera **7.97:1**, PASS contra la banda impresa. **7.6** 5.68 → **5.71 m/s**, PASS. **7.7**
  **15.70 m/s** sin cambio, porque la velocidad máxima nivelada es un balance de fuerzas y no de
  momentos: lo que se movió es la posición del elevador que la sostiene. **7.8** despegue 23.88 m,
  aterrizaje **0.61 m/s a 7.63 m/s** (era 0.44 a 8.34), actitud 5.85° (era 6.07), calle de
  aterrizaje **9.44 m** (era 11.31), giro de la rueda de nariz 1.51 m sin cambio. Sigue en MISS
  contra su banda provisional.
- **Los seis archivos fuera de la superficie de esta unidad, en una segunda pasada, y qué tenían.**
  Ninguno estaba en rojo por un defecto del modelo: afirmaban números de antes de T13, y lo que
  había que mover eran sus **bandas**, que codificaban la física vieja. `tests/scenario/climb.test.ts`
  (1.48 m/s contra 1.85–1.95, y 14.03 m/s contra 13.3–13.7), `tests/scenario/glide.test.ts` (planeo
  manos fuera **7.97 : 1** contra 7.2–7.8, y el cociente mejor/manos fuera **1.174** contra > 1.2),
  `tests/scenario/landing.test.ts` (hundimiento **0.607 m/s** contra < 0.5, actitud derivada a la
  velocidad de toque **7.29°** contra < 7, y el cociente con flare **0.609** contra < 0.6),
  `tests/demo.test.ts` (`alt=0.02` en el segundo en que las ruedas se van contra > 0.05),
  `tests/unit/ground.test.ts` (la premisa `samples > 300` de un barrido que ahora se va al aire
  antes: **71**) y `tools/sign-off/report.test.ts`, que repite esas bandas y caía con ellas más el
  7.3 por la lectura por actitud que dejó de adelantarse. Un caso de esa pasada merece decirse: **el
  duplicado del aterrizaje en el informe tenía escrito a mano el elevador del mejor planeo viejo**,
  así que habría seguido midiendo una aproximación que el avión ya no vuela; ahora sigue
  `GLIDE.best.elevator` y no puede separarse de la suite. Con las seis bandas al día la suite queda
  **358/358** y el informe **17/17**. `docs/calibration` no se tocó en esta unidad —al cerrarla
  todavía decía que la línea de empuje pasa por el CG— y esa pasada es la unidad del documento:
  §7.2, §7.5, §7.8, §8 y la nota A15.
- **Verificación**: `npx tsc --noEmit` limpio; `npx vitest run` **358/358 verdes**, porque el rojo
  de los seis archivos se cerró en la segunda pasada de arriba sin tocar física (ninguno de los
  siete tests era un defecto del modelo); `npm run sign-off` imprime la tabla con las filas nuevas y
  sale **17/17**, con 7.2 y 7.8 en `MISS`; `npm run demo --
  --smoke=20` pasa de `4s wheels=air ias=13.8 alt=0.80` a `3s wheels=air ias=13.1 alt=0.02`, o sea
  se va del piso **un segundo antes**, y termina 33.22 m arriba en vez de 40.49 m porque el ascenso
  sostenido a fondo bajó de 1.89 a 1.48 m/s. `src/render/**` y `src/app/**` sin tocar; el diff son
  cuatro archivos de `src/core` (`aircraft`, `forces`, `simulation`, `trim`), el `slipstream` del
  data file, cinco tests de unidad, cuatro escenarios (`takeoff`, `climb`, `glide`, `landing`),
  `tests/demo.test.ts`, el informe de sign-off y este documento.

**T14 — the two replay budgets are read on the thread that runs the replay**
(route `worker`; the commit is the parent's, so the row stays at `—`). R3-002 closed where T10
left it: the guard had the right idea — CPU time, not wall clock — and the wrong scope.

- **The red, with its exact message.** `npx vitest run` on this branch:
  `tests/unit/replay.test.ts > replays ten minutes of flight in the CPU time its 150,000 steps
  cost` → `AssertionError: expected 4741.112 to be less than 3000`, while the same file alone
  read 596 ms. No physics had changed. Vitest 3 runs one file per forked child, so the child
  that measured this replay also paid for its own V8 GC threads and for a host whose twelve
  cores were all running someone else's work; `process.cpuUsage()` is per process and could not
  tell the replay from either.
- **One instrument, per thread.** `measureCpu(work)` is now the only place either budget reads a
  clock, and it reads `process.threadCpuUsage()`: the user + system CPU of the thread that calls
  `replay`, which is where every fixed step runs. Wall clock is asserted nowhere in the file, and
  the docblocks say so — the suite runs its files in parallel, so elapsed time says more about the
  other workers than about the simulator. Where the API is missing (Node 23+ has it, the README
  supports 22.18) it falls back to `process.cpuUsage()`, documented beside the helper as the weaker
  instrument it is rather than as an equivalent.
- **The instrument is pinned, RED then GREEN.** `the CPU a replay is charged for › charges the
  replay for its own thread and not for another thread of the process` starts a worker thread that
  spins for 400 ms, holds the burn open across the whole reading with a shared flag, and blocks so
  that the burn lands inside the window and the measuring thread contributes nothing to it. With the
  process-wide instrument: `AssertionError: expected 490.701 to be less than 200` — the 400 ms burn
  plus its own overhead. With `process.threadCpuUsage()`: the reading is ~1 ms of replay and the
  process-wide number beside it still shows the burn, so the test is not vacuous.
- **Measured.** Three runs of the file **alone**: air **467 / 499 / 502 ms**, taxi **5,739 / 5,983 /
  5,775 ms**. Six runs of `npx vitest run` with the whole suite beside it in twelve workers: air
  **1,396–2,136 ms**, taxi **7,798–10,595 ms**. Both budgets unchanged — air **3,000 ms** (1.4x the
  worst suite reading, 3x M1's second) and grounded **18,000 ms** (1.7x the worst suite reading,
  3.0x the solo cost). Only the instrument moved; no number was raised to reach green.
- **The guards still bite, measured in a scratch copy of the tree with the test file untouched.**
  Twice the work per step (a second pure `step` call per step, trajectory identical): air 838 ms,
  taxi 11,163 ms, both green — the margins above are real and not decoration. T7's regression
  (the trim solve back on every `aerodynamicMoment` call): air **4,642 ms, red against 3,000**, taxi
  9,660 ms. Five times the work per step: taxi **28,120 ms, red against 18,000**, air 2,147 ms —
  which is the air budget's job, and it does it at a factor five above a 467–502 ms baseline.
- **The limit that remains, stated rather than papered over.** CPU time discards the run queue, not
  the frequency: a saturated host retires the same instructions slower. The air replay measured
  2.9–4.3x its solo CPU with twelve workers beside it and the taxi 1.3–1.8x, which is why both
  budgets are stated against a measured range instead of an idle-host number, and why the margins
  are 1.4x and 1.7x rather than the 5x T10 could quote from a quiet host.
- **Also in this unit, and it is a comment.** `WHEEL_IDS`'s docblock said it was "the HUD's own list
  while it is still wired to the Ranger (odd/tasks/pa18-super-cub.md, T5)". T5 landed: the HUD, the
  app's readings and the terminal demo all ask `wheelIds(aircraft)`, and nothing under `src/` reads
  the constant any more. The docblock now says what it is — the tricycle trio the unit tests iterate
  — and no executable line in `src/core/ground.ts` changed.
- **Verification**: `npx tsc --noEmit` clean; `npx vitest run` green three times in a row (33 files,
  562 tests: 559 passed, 3 skipped) with the host between load average 2.0 and 8.7, and three more
  runs printing the readings — air **1,596 / 1,579 / 1,396 ms**, taxi **10,595 / 7,798 / 8,368 ms**,
  all green. The file alone is 9/9 green (7.4–8.9 s of wall clock). The diff touches `tests/unit/replay.test.ts`,
  one docblock in `src/core/ground.ts` and this document.

**T14, second round — the budgets are charged against a calibration on the same thread**
(route `worker`; the commit is the parent's, so the row stays at `—`). The previous round left one
hole: thread CPU removed the process's other threads, not the host's speed. Measured on this host,
full suite, twelve workers, before this round: green air readings 1,814–2,054 ms and taxi 9,387–9,747
ms, and one red run at load average **8.36** read air **3,739 ms against 3,000** for a replay nobody
had slowed down. CPU seconds inflate under contention — a saturated core clocks down and a busy
hyperthread sibling halves the instructions it retires — so an absolute CPU budget was still, in
part, measuring the host.

- **The fix is a ratio, taken in the same run on the same thread.** `charge(work)` is now the one
  place either budget reads a clock: one calibration pass before the work, one after, the two
  averaged, and the work divided by that. The calibration is `calibrationPass(20_000_000)` — a 32-bit
  LCG step, one multiply, one modulo and one increment per iteration, state always under 2^53, no
  array, no object, no property load, nothing allocated. Its output is pinned
  (`CALIBRATION_SINK = 66_941_813`), so a shortened or elided loop fails a test instead of quietly
  cheapening the unit, and a one-million-step warm-up runs first so the first bracket does not pay
  V8's compile.
- **The thresholds did not move, and the arithmetic is in the docblock.** One pass cost **248.7 ms**
  on this host — the mean of the ten brackets taken beside the two replays across five solo runs
  (226.0–272.0 ms) — so air is `3,000 / 248.7 = 12.06` units and the taxi `18,000 / 248.7 = 72.38`
  units. The constant is a measurement and not a round number on purpose: rounding it up would
  loosen both budgets. Its ~10 % spread moves the effective limit by far less than the margin.
- **Measured, file alone.** Five runs of `tests/unit/replay.test.ts` (load average 2.1–2.5): air
  **446.7 / 435.6 / 548.1 / 514.4 / 663.2 ms → 1.96 / 1.93 / 2.34 / 1.93 / 2.68 units**, taxi
  **5,449.7 / 6,750.9 / 6,461.7 / 6,525.6 / 7,056.6 ms → 22.9 / 26.0 / 26.3 / 24.0 / 26.2 units**.
- **Measured, full suite in twelve workers.** Five runs (load average 2.3 → 8.5): air
  **1,830.5–2,680.8 ms → 2.61–3.83 units**, taxi **6,426.8–8,145.1 ms → 24.0–28.6 units**. The
  milliseconds moved by 4x with the load and the units did not. The worst air reading taken with the
  suite beside it used to leave 1.4x of headroom in milliseconds; in units it leaves **3.1x**.
- **Both guards still bite**, probed in a scratch copy with the per-step work multiplied (extra
  `step` calls whose results are discarded, trajectory identical, this file untouched): 2x — air
  **3.67**, taxi **46.6**, both green; 4x — taxi **80.24, red against 72.38**; 6x — taxi 126.4, air
  9.41; 8x — air 11.83, green; 10x — air **14.36, red against 12.06**, taxi 228.9. A 2x per-step
  regression is green, and it was green before this round too: the previous entry records air 838 ms
  and taxi 11,163 ms for a doubled step, both inside 3,000/18,000. That is arithmetic rather than
  decay — 3,000 ms is about six times the air replay's own work — so nothing short of moving the
  budget can make a 2x regression trip it, and no round of this has moved it. What the air guard does
  catch is the regression it was built for: T7's per-step solve reads **4,642 ms → 18.7 units**.
- **The pin test survives, and gained a term.** It still burns 400 ms on a sibling thread, holds the
  burn open across the whole reading and asserts the two instruments on either side of it; it now
  also asserts the charge in the unit the budgets are written in (`< 0.25` of a pass, against a
  measured 0.007–0.033 with the burner live, where the burn alone is worth ~1.6 passes). Probed in a
  scratch copy with the whole instrument reading the process again: **red at 0.438 units**, and the
  absolute check would have passed that same run at `166.86 < 200` — so the new assertion catches a
  mistake the old one can miss. A calibration read process-wide while the work stays per thread
  measures 0.052 units and passes, which is why the absolute check stays instead of being replaced
  by the ratio.
- **What it does not catch, stated in the test.** A slowdown that hits the calibration and the replay
  equally divides out. That is acceptable because the calibration is a fixed arithmetic loop and not
  the model: nothing under `src/` can make it cost more, so a slower step, contact solver or trim
  solve lands on the replay's side of the division only. Cache pressure still inflates the replay and
  not the loop — that is the ~1.4x residual in units with twelve workers beside it, and the reason
  the margins are 3.1x and 2.5x instead of 5x.
- **Verification**: `npx tsc --noEmit` clean. `npx vitest run` five times in a row, all green (33
  files, 564 tests: 561 passed, 3 skipped), load average at the start of each run **1.16 / 3.43 /
  5.11 / 6.23 / 7.24** and at the end **3.43 / 5.11 / 6.23 / 7.24 / 9.16** — the last one above the
  8.36 that produced the red this round exists for; and twice more after comment-only tidies of the
  docblocks (load average 4.44 and 4.39, all green). The file alone: 11/11 green, 9.2 s of wall
  clock. Scratch copies of the tree lived in `/tmp/r3002-*`, outside the worktree, and are named for
  the parent to remove.
