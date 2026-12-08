export const LOCAL_COMMANDS = Object.freeze({
    1: "AVANZAR",
    2: "RETROCEDER",
    3: "GIRAR_IZQUIERDA",
    4: "GIRAR_DERECHA",
    5: "SUBIR_BRAZO",
    6: "BAJAR_BRAZO",
    7: "ABRIR_PALA",
    8: "CERRAR_PALA",
    9: "LUZ",
    10: "SONIDO",
    11: "DETENER"
});

export function sendLocalCommand(code) {
    // TWIN_MODE_GUARD
    if (document.getElementById("mode-real")
        ?.classList.contains("btn-warning")) {
        return false;
    }

    const command = LOCAL_COMMANDS[code];

    if (!command) return false;

    const event = new CustomEvent("twin:command", {
        detail: { command, code, duration: 1000 },
        cancelable: true
    });

    return !document.dispatchEvent(event);
}

