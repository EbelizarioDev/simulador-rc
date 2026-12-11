# Simulador-RC

Simulador de vuelo de aeromodelos a radio control, pensado para quien recién entra
al hobby. Fija el vocabulario del dominio; no describe implementación ni alcance técnico.

## Language

### El hobby y el producto

**RC (radio control)**:
Vuelo de un aeromodelo comandado por radio desde el suelo, por un piloto que ve el
modelo desde afuera y no tiene ningún instrumento a bordo.
_Avoid_: dron, FPV, aeromodelismo (a secas: incluye vuelo libre sin radio)

**Principiante**:
Persona que nunca voló un aeromodelo RC, o que todavía no logra aterrizar sin ayuda.
_Avoid_: usuario nuevo, novato, beginner

**Simulador de RC**:
Programa que reproduce el vuelo de un aeromodelo RC para practicarlo sin romper nada.
_Avoid_: juego de aviones, flight sim

**Arco de entrenamiento**:
Secuencia de lecciones que lleva a un principiante a aterrizar sin ayuda.
_Avoid_: curso, campaña

**Lección**:
Unidad del arco de entrenamiento, con una condición de aprobado medible.
_Avoid_: nivel, tutorial, misión

**Elección de dispositivo**:
Pantalla que abre la página en cada carga y pregunta con qué se va a volar: teclado, mando o radio. Teclado deja volar de inmediato; mando y radio abren la calibración con esa clase ya elegida. No guarda nada.
_Avoid_: onboarding, bienvenida, asistente, tutorial

**Prueba de novato**:
Prueba de aceptación de M10: alguien que nunca vio el proyecto debe volar en menos de 60 segundos sin leer nada (`docs/newcomer-trial.md`).
_Avoid_: test de usuario, demo

**Porrazo**:
Choque del modelo contra el terreno o un obstáculo.
_Avoid_: crash, accidente, siniestro

**Telemetría**:
Los datos que el simulador registra de cada vuelo, y con los que aprueba lecciones y
diagnostica porrazos.
_Avoid_: métricas, log, registro

**Escala (modelo a escala)**:
Réplica de una aeronave real, volada como se vuela la real.
_Avoid_: modelo genérico, avión de hobby

### Fidelidad

**Fidelidad de comportamiento**:
Qué tan cerca vuela el modelo de la aeronave real que replica: despegue, pérdida, rodadura y
respuesta a los controles.
_Avoid_: realismo, física real

**Fidelidad de forma**:
Qué tan cerca está la geometría del modelo de la silueta y las secciones de la aeronave real.
_Avoid_: parecido, detalle, exactitud

**Fidelidad de presentación**:
Qué tan cerca se ve y se oye el modelo de la aeronave real: acabado de superficie, librea, luz,
sombra y sonido.
_Avoid_: gráficos, estética, look

### Aeronaves

**Ala fija**:
Aeronave cuya sustentación viene de alas fijas. El único tipo de aeronave en alcance.
_Avoid_: avión (ambiguo con aviación tripulada)

**Planeador**:
Ala fija sin motor, que vuela con la energía del aire: térmicas, ladera o remolque.
_Avoid_: velero, glider, planeador a motor

### Configuración del aeromodelo

**Configuración**:
Combinación de tren de aterrizaje, planta motriz y material de un aeromodelo. Las
combinaciones son libres y las tres cambian el vuelo.
_Avoid_: variante, versión, skin, preset

**Tren triciclo**:
Tren de tres ruedas con la principal adelante del centro de gravedad y una rueda de
morro direccional.
_Avoid_: triciclo, tren de morro, nose gear

**Tren convencional**:
Tren de dos ruedas principales adelante y un patín o rueda de cola; la carrera de
despegue exige timón activo.
_Avoid_: taildragger, tren trasero, patín de cola (es una parte, no el tren)

**Flotadores**:
Reemplazan el tren de aterrizaje por dos flotantes para operar desde agua; no son una
variante del tren, son otra interfaz con la superficie.
_Avoid_: pontones, floats, hidroavión (es la categoría del avión, no la pieza)

**Nitro**:
Planta motriz de combustión a metanol con nitrometano, encendida por bujía glow: tiene
retardo en la respuesta y su masa cambia a medida que consume combustible.
_Avoid_: gasolina, nafta, combustión (a secas), glow

**Eléctrico**:
Planta motriz de motor brushless y batería: empuje instantáneo y masa constante.
_Avoid_: motor a batería, motor eléctrico (el adjetivo solo no distingue la configuración)

**Balsa**:
Construcción en madera balsa entelada: liviana y rígida, más cara y más frágil frente al golpe.
_Avoid_: madera, kit de madera

**Foam**:
Construcción en espuma expandida: más barata, más pesada y de superficie rugosa.
_Avoid_: espuma, gomaespuma, telgopor, EPO (es un tipo de foam, no el material genérico)

### Entrada

**Emisora**:
El control de mano del piloto, con sticks y switches, que transmite al modelo; puede
conectarse a la PC como joystick HID o no conectarse en absoluto.
_Avoid_: radio, control, transmisor, mando

**RTF (Ready-To-Fly)**:
Aeromodelo que se vende listo para volar, con emisora incluida; esa emisora a menudo no
tiene forma de conectarse a una PC.
_Avoid_: kit completo, combo

**Mando**:
Control tipo Xbox o PlayStation, con sticks autocentrantes. Segunda entrada aceptada,
para quien no tiene una emisora conectable.
_Avoid_: gamepad, joystick (es el dispositivo HID genérico, no el control de consola)

**Canal**:
Una de las magnitudes de control que la emisora transmite y la aeronave obedece:
acelerador, alerones, elevador, timón.
_Avoid_: eje, input, función

**Trim**:
Corrección permanente y fina de un canal, para que el modelo vuele recto sin tocar el stick.
_Avoid_: ajuste, offset

**Expo**:
Curva que suaviza el recorrido de un canal cerca del centro del stick.
_Avoid_: curva, sensibilidad

**Dual rate (DR)**:
Recorrido máximo de un canal, conmutable en vuelo.
_Avoid_: límite, escala, rango

**Trinquete virtual**:
Mecanismo que hace que el acelerador se quede donde lo dejaste: físico en una emisora,
emulado por software en un mando.
_Avoid_: ratchet, freno, retención

### Vista

**Vista de piloto**:
Cámara fija en el puesto del piloto, a la altura de sus ojos, mirando el modelo desde afuera.
Es la vista en la que se aprueban las lecciones.
_Avoid_: tercera persona, cámara externa, vista normal

**Chase cam**:
Cámara que sigue al modelo desde atrás. Ayuda opcional y desactivable; nunca válida para aprobar.
_Avoid_: tercera persona, cámara trasera, follow cam

### Daño

**Daño**:
Degradación de una pieza por un golpe, que cambia cómo vuela el modelo. No es un efecto
visual: si no altera el vuelo, no es daño.
_Avoid_: rotura, siniestro, destrucción

**Daño crítico**:
Daño que deja al modelo sin empuje o sin control —hélice o montura de motor destruidas—
y termina el vuelo.
_Avoid_: daño total, pérdida, crash

**Zona de daño**:
Una de las cuatro piezas que un golpe puede romper: hélice, montura de motor, ala, tren.
_Avoid_: pieza, componente, submodelo
