# Integracion de vision por computadora 5.1

## Procedencia

- Proyecto original: Julioces-m/practica-5-1-cv-iot.
- Revision original: 897d895.
- Biblioteca: MediaPipe Tasks Vision 1.2.3.
- Modelo: Hand Landmarker float16, version 1.

## Organizacion

- assets/js/modalities/vision/: algoritmos de vision.
- assets/vendor/mediapipe/: biblioteca y dependencias WASM.
- assets/models/: modelo de reconocimiento.
- assets/css/: estilos de interfaz.
- tests/vision/: pruebas automatizadas.
- licenses/: licencias y avisos correspondientes.

## Principios de integracion

- Reutilizar los algoritmos originales.
- Separar presentacion, logica y recursos.
- Cargar MediaPipe solamente cuando sea necesario.
- No duplicar autenticacion ni conexiones WebSocket.
- Utilizar el controlador multimodal centralizado.
- Mantener las nuevas modalidades en DEMO inicialmente.
- Priorizar DETENER ante perdida de seguimiento.
- No almacenar imagenes de la camara.
- No incluir credenciales privadas en el frontend.

## Estado

Los algoritmos originales aprobaron 46 pruebas automatizadas.
La integracion con la interfaz y el gemelo digital esta pendiente.
No se ha realizado validacion fisica de esta integracion.
