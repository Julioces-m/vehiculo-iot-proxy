# Control multimodal de la excavadora

DEMO ejecuta las entradas localmente en el gemelo. Las secuencias DEMO consultan sus pasos mediante la API y se reproducen en el navegador. El catálogo público y los invitados conservan su flujo de simulación.

En REAL, gestos, sensores y voz están disponibles en la excavadora original (ID 1, sin empresa asignada). Se requiere una sesión con permisos de control y monitoreo, conexión WSS autenticada con presencia del dispositivo y comandos activos que coincidan con el catálogo de la excavadora. El panel exige confirmar el armado y recibir el ACK de DETENER antes de aceptar movimientos. Cambiar de modalidad física requiere armarla de nuevo.

- **Gestos y sensores** envían un pulso de hasta 500 ms por activación. Una entrada sostenida no lo renueva. Tras cambiar de gesto o inclinación, vuelve a neutro para iniciar otro pulso.
- **Voz IA** valida la propuesta contra el catálogo autorizado y solicita confirmación individual. El pulso dura entre 500 y 1 000 ms según la instrucción aceptada. La confirmación de voz espera los ACK del movimiento y de la parada.
- **DETENER** interrumpe la entrada activa y tiene prioridad sobre una petición de movimiento en curso. Si el navegador pierde el foco, la presencia WSS o la autorización, invalida las entradas e intenta detener por la API. La pérdida de fotogramas o de lecturas libera el control de la modalidad y detiene el pulso en curso. Una parada sin confirmar conserva el bloqueo hasta verificar otro DETENER y armar de nuevo.
- **Gemelo digital** aplica eventos de ejecución confirmados recibidos mediante WSS. El ACK REST sirve al control y al historial. Las secuencias REAL conservan la autorización temporal renovable y la cancelación por identificador de ejecución.

## Pruebas automatizadas

Desde la raíz del repositorio, ejecutar con Node.js y Edge o Chromium instalados. `IOT_BROWSER` permite indicar una ruta alternativa al navegador.

```powershell
$iotTests = @(Get-ChildItem tests -Filter '*.test.mjs' -Recurse | ForEach-Object FullName)
node --test --test-concurrency=2 @iotTests
```

Las pruebas usan respuestas REST y eventos WebSocket simulados. Cubren el armado, el rechazo en otras unidades, STOP prioritario, pérdida de entradas y foco, autorización caducada antes de un reenvío, confirmación de voz, secuencias REAL, sincronización del gemelo y regresiones de DEMO, Administración y Monitoreo.

Resultado con Node.js 24 y Edge en modo headless el 10 de diciembre de 2026. 158 pruebas aprobadas, 0 fallidas. Las pruebas no conectaron ni accionaron hardware.

## Validación física pendiente

Medir el tiempo entre el envío de DETENER y la inmovilización, comprobar el orden de ACK bajo latencia y desconexión, y verificar el comportamiento del controlador físico y su corte de alimentación. Los tiempos de pulso indican cuándo solicita la parada el navegador. La conectividad, el backend y la respuesta del actuador determinan la duración física.
