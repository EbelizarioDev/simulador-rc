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

## Tasks

| ID | Task | Specs | Route | Commit |
|---|---|---|---|---|
| T1 | Convenciones de unidades (SI) y frames — Cuerpo: X adelante, Y derecha, Z **abajo** (right-handed, alineado con NED) — con tests que fijan los signos de α, β y momentos | S6 | worker | `7f21d41` |
| T2 | Esquema de parámetros del Ranger y **valores derivados** (AR, MAC, carga alar, inercia desde geometría); nada derivable se escribe a mano | S1, S2 | inline | `1018904` |
| T3 | Curvas aerodinámicas: CL(α) lineal, CLmax, pérdida progresiva post-α_stall, CD(α) parásita + inducida | S6 | inline | — |
| T4 | Integrador 6DOF a paso fijo 1/250 s, determinista, sin reloj de pared en el core | S6 | inline | — |
| T5 | Atmósfera: viento constante + ráfagas desde generador sembrado (reproducible) | S7 | inline | — |
| T6 | Escenarios de calibración contra `docs/calibration/ranger-v2-1220.md` §3: despegue y rodadura, ascenso, pérdida, viraje de 30°, planeo sin motor | S1, S2 | inline | — |
| T7 | Telemetría: frame con magnitudes cerradas, ring buffer de 5 s a 100 Hz, replay desde un script de entradas | S6 | inline | — |
| T8 | Documento de resultados: números logrados vs objetivos, y el cuestionario de verificación para que el dueño lo confronte con el avión real | S2 | inline | — |

Dependencies: T1 → T2 → T3 → T4 → (T5, T6) → T7 → T8. All inline: each task depends on the
previous one, so there are no independent units to delegate.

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

**Evidencia de implementación**:

- T1 → `7f21d41`; T2 → `1018904`. 45 tests verdes, `tsc --noEmit` limpio.
- La delegación a `gentle-ai-worker` funciona (T1), pero quedó bloqueada para T2: el writer
  exige que la raíz de sesión sea un worktree git, y esta sesión vive en `~` mientras el
  proyecto está en `~/repos/simulador-rc`. T2 se hizo inline. Para futuras features: abrir
  la sesión desde el repo, no desde `$HOME`.
- T2 requirió `@types/node` como devDependency (el test lee el JSON con `node:fs` para no
  agregar `resolveJsonModule` al core). Cambio de configuración, no de comportamiento.
- **T2 revisado con datos reales** → `9986fde`. El dueño aportó: batería 3S 2200 mAh 50C
  (masa 1.090 kg), deflexiones del manual en los rates que él vuela (alerón low 8 mm,
  elevador low 10 mm, timón high 15 mm) y la cota de empuje ("casi 1 a 1 pero no hace
  hover" ⇒ T/W < 1). Derivados actualizados: carga alar 4,29 kg/m², pérdida 7,27 m/s,
  empuje estático 9,9 N. Los milímetros se guardan como publicados y el ángulo de
  deflexión se **deriva** de una cuerda de superficie estimada.
