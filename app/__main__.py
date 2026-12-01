"""Punto de entrada: `python -m app` arranca el servidor y abre el navegador."""
import threading
import webbrowser

import uvicorn

from .config import HOST, OPEN_BROWSER, PORT


def main() -> None:
    url = f"http://localhost:{PORT}"
    print(f"\n  StreamIA en marcha: {url}  (Ctrl+C para salir)\n")
    if OPEN_BROWSER:
        threading.Timer(2.0, webbrowser.open, args=[url]).start()
    uvicorn.run("app.main:app", host=HOST, port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
