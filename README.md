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
node --test tests/platform.test.mjs tests/platform.browser.test.mjs
```

Se necesita Node.js 24 y Edge o Chromium. Si el navegador está en otra ruta, define `IOT_BROWSER` con su ejecutable. La prueba inicia un servidor local, reemplaza REST y WebSocket por datos de prueba en un perfil temporal y escribe las capturas en la carpeta temporal que informa en su salida. El servidor de pruebas deniega conexiones a servicios externos.

## Contratos e integración

- **Control.** El listado autenticado y el detalle de `/api/v1/vehiculos` determinan la unidad, el catálogo y los permisos visibles de la sesión. Comandos, ejecución y cancelación de demos usan las rutas REST existentes. El panel distingue solicitud, aceptación y confirmación. La cruceta utiliza clics. El joystick continuo y la prioridad de parada en el backend quedan pendientes.
- **Monitoreo.** El estado se consulta por REST con el detalle autorizado de la unidad. La lista de hasta diez movimientos se construye con confirmaciones individuales de esta sesión. El historial persistente requiere autorización por recurso en el backend. El puente WSS configurado solo encamina la unidad 1. Las demás unidades pueden consultar el estado REST.
- **Administración.** El dashboard y las unidades reutilizan el listado autenticado en modo de lectura. Las demás secciones muestran su estado de integración y no envían escrituras.
- **Conectividad.** Los indicadores distinguen API, MySQL y la sesión WSS del navegador. El dispositivo se muestra por eventos de presencia del canal autenticado. La versión desplegada, los certificados y la configuración efectiva se verifican por separado.

## Organización

- `js/main.js`, `state.js`, `navigation.js` y `authentication.js` coordinan rutas, sesión y unidad seleccionada.
- `js/api.js` y `websocket.js` contienen clientes REST y WSS.
- `js/control.js`, `monitoring.js`, `administration.js` y `connectivity.js` separan las vistas y su estado.
- `index.html` y `css/styles.css` conservan el tema industrial y cargan Bootstrap 5.3.9 localmente desde `assets/`.
- `vercel.json` define los rewrites REST. `api/ws.ts` implementa el puente WebSocket.
