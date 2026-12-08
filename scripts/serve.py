from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from functools import partial

ROOT = Path(__file__).resolve().parent.parent

class DevelopmentHandler(SimpleHTTPRequestHandler):

    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".css": "text/css",
        ".wasm": "application/wasm",
        ".task": "application/octet-stream",
        ".json": "application/json",
        ".svg": "image/svg+xml",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

handler = partial(
    DevelopmentHandler,
    directory=str(ROOT)
)

server = ThreadingHTTPServer(
    ("127.0.0.1", 5500),
    handler
)

print("=" * 50)
print("PRACTICA 5.4 - GEMELO DIGITAL")
print("http://localhost:5500/")
print("MediaPipe, JavaScript y WASM habilitados")
print("=" * 50)

try:
    server.serve_forever()
except KeyboardInterrupt:
    print("\nServidor detenido")
finally:
    server.server_close()
