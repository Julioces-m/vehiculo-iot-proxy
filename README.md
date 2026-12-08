# Vehículo IoT · Panel industrial

Plataforma integrada de las prácticas 4.1 Control, 4.2 Monitoreo y 4.3 Administración. El frontend es estático y las rutas hash funcionan desde GitHub Pages.

## Desarrollo local

Desde la raíz del repositorio:

```powershell
python -m http.server 8080 --bind 127.0.0.1
```

- [Control](http://127.0.0.1:8080/#/control)
- [Monitoreo](http://127.0.0.1:8080/#/monitoreo)
- [Administración](http://127.0.0.1:8080/#/administracion)

La ejecución normal usa el backend configurado en `js/config.js`. Para validar el panel sin conexión al backend ni al vehículo, ejecuta las pruebas del navegador:

```powershell
node --test tests/*.test.mjs
```

Se necesita Node.js 24 y Edge o Chromium. Si el navegador está en otra ruta, define `IOT_BROWSER` con su ejecutable. La prueba inicia un servidor local, reemplaza REST y WebSocket por datos de prueba en un perfil temporal y escribe las capturas en la carpeta temporal que informa en su salida. El servidor de pruebas deniega conexiones a servicios externos.

## Contratos e integración

- **Control.** El listado autenticado y el detalle de `/api/v1/vehiculos` determinan la unidad, el catálogo y los permisos visibles de la sesión. Comandos, ejecución y cancelación de demos usan las rutas REST existentes. Se muestran solicitud, aceptación, orden DETENER enviada y ACK cuando están disponibles. La cruceta utiliza clics y el joystick admite ratón, táctil y teclado. La verificación física de DETENER queda pendiente.
- **Monitoreo.** El detalle REST se consulta al seleccionar una unidad, entrar a Monitoreo y reconectar WSS. Si `/health` anuncia `historial_ack: "proceso"`, se consulta el historial autorizado y se valida `X-Historial-Alcance: proceso`. Ese historial cubre el proceso actual del servidor. El historial persistente depende de verificar en RDS la procedencia de los movimientos. Los datos REST y WSS se combinan por ID de orden y se limitan a diez confirmaciones.
- **Administración.** El dashboard y las unidades reutilizan el listado autenticado en modo de lectura. Las demás secciones muestran su estado de integración y no envían escrituras.
- **Conectividad.** Los indicadores distinguen API, MySQL y la sesión WSS del navegador. El dispositivo se muestra por eventos de presencia del canal autenticado. La versión desplegada, los certificados y la configuración efectiva se verifican por separado.

## Organización

- `js/main.js`, `state.js`, `navigation.js` y `authentication.js` coordinan rutas, sesión y unidad seleccionada.
- `js/api.js` y `websocket.js` contienen clientes REST y WSS.
- `js/control.js`, `monitoring.js`, `administration.js` y `connectivity.js` separan las vistas y su estado. `joystick-input.js` gestiona la interacción y `joystick-motion.js` serializa las órdenes y las transiciones de parada.
- `index.html` y `css/styles.css` conservan el tema industrial y cargan Bootstrap 5.3.9 localmente desde `assets/`.
- `vercel.json` define los rewrites REST. `api/ws.ts` implementa el puente WebSocket.

## Configuración WSS para un despliegue posterior

El panel abre `/api/ws?vehiculo_id=<id>` en el mismo origen del proxy REST que indica `js/config.js`. El relay compartido de `api/ws.ts` y `ws.js` solo acepta un ID positivo y reenvía al origen fijo `UPSTREAM_WS_URL` con ruta `/ws/vehiculos/<id>`. Conserva el cierre 1008. El valor predeterminado de la ruta sin parámetro conserva el cliente anterior de la unidad 1.

Configura `ALLOWED_ORIGIN` con el origen real de GitHub Pages y `UPSTREAM_WS_URL` con el origen WSS de EC2 y certificado válido. Cuando EC2 use el puente TLS interno, configura `WS_BRIDGE_SHARED_SECRET` como variable protegida de Vercel. El navegador no recibe ese secreto. EC2 debe conservar la ruta completa en el upgrade. Verifica también que los rewrites de `vercel.json` apunten al HTTPS vigente y que FastAPI permita el origen del panel y exponga el encabezado del historial.

## Joystick y rearme

La zona muerta radial se define en `CONFIG.JOYSTICK_DEAD_ZONE` como fracción del radio, con valor inicial de 0.22. El mando usa una sola dirección de los códigos 1 a 4. Para habilitarlo, la unidad debe autorizar al menos una dirección y DETENER. Con el mando enfocado funcionan las flechas y Escape termina la interacción.

El joystick envía una orden por dirección. Un cambio requiere DETENER confirmado antes de emitir la siguiente dirección. Al neutralizar, soltar, cancelar un puntero, perder captura o interrumpir un gesto activo se intenta una única parada. Navegar sin una interacción activa no genera ninguna orden. El botón DETENER puede interrumpir una orden pendiente.

Se guarda una marca local por unidad hasta comprobar la parada. Si el ACK falta o una orden anterior sigue sin poder ordenarse respecto de DETENER, el joystick y los movimientos quedan bloqueados y el operador debe pulsar DETENER para obtener un ACK nuevo. El navegador no repite movimientos inciertos. La marca de la pestaña y el ACK son ayudas de operación. Una pérdida de red, una solicitud HTTP que llega tarde o el cierre del navegador pueden impedir verificar la parada. El paro físico y el comportamiento del firmware se validan en banco.

---

## Practica 5.4 - Gemelo digital

### Autor

Julio Cesar Meneses
Ingenieria en Sistemas Computacionales

### Descripcion

Gemelo digital tridimensional articulado de la excavadora
970 TOP, integrado en la plataforma CONTROL existente.

### Funcionalidades

- Modelo tridimensional personalizado con Three.js.
- Control mediante joystick y botones individuales.
- Reconocimiento de manos con MediaPipe Tasks Vision.
- Calibracion neutral y control por gestos.
- Modos DEMO y REAL.
- Secuencias virtuales obtenidas desde RDS.
- Sincronizacion mediante eventos WebSocket.
- Validacion de comandos y permisos.
- Detencion prioritaria y proteccion ante desconexion.
- Interfaz responsiva para escritorio y dispositivos moviles.

### Tecnologias

HTML5, CSS3, Bootstrap 5, JavaScript ES Modules,
Three.js, MediaPipe, Python FastAPI, AWS EC2,
MySQL RDS, REST, HTTPS y WSS.

### Organizacion

- assets/css/: hojas de estilos.
- assets/js/: modulos JavaScript.
- assets/js/modalities/: modalidades de control.
- assets/models/: modelos de reconocimiento.
- assets/vendor/: dependencias externas.
- assets/favicon/: identidad visual.
- docs/: documentacion tecnica.
- tests/: pruebas automatizadas.
- licenses/: licencias de terceros.
- scripts/: herramientas de desarrollo.

### Ejecucion local

    npm ci
    python scripts/serve.py

Abrir http://localhost:5500/

### Pruebas

    node --test

Resultados registrados:

- Frontend: 133 pruebas aprobadas, 0 fallidas.
- Backend: 79 pruebas aprobadas anteriormente.
- Total acumulado: 212 pruebas automatizadas.

### Seguridad y limitaciones

DEMO no genera movimientos fisicos.

REAL requiere autenticacion, permisos y armado explicito.
La pose tridimensional es estimada mediante eventos de
ejecucion, no una medicion directa mediante sensores.

Las nuevas modalidades de vision funcionan en DEMO.

Las secuencias fisicas permanecen deshabilitadas.

Pendientes: integracion de sensores y voz, comparacion
dimensional final de seis vistas y calibracion fisica
de velocidades.

### Infraestructura

API:
https://excavadora-iot-backend-bridge.vercel.app

WebSocket:
wss://excavadora-iot-backend-bridge.vercel.app/api/ws

### Publicacion

GitHub Pages aloja exclusivamente el frontend.
Los servicios REST y WSS permanecen en la infraestructura
existente.
