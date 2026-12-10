const LOCAL = ["localhost", "127.0.0.1"].includes(
    window.location.hostname
);

export const CONFIG = {
    API_BASE: LOCAL
        ? "http://127.0.0.1:8001"
        : "https://excavadora-iot-backend-bridge.vercel.app",

    WS_PATH: LOCAL
        ? "/ws/vehiculos"
        : "/api/ws",

    LOCAL_LAB: LOCAL,
    JOYSTICK_DEAD_ZONE: 0.22,
    REQUEST_TIMEOUT_MS: 10000,
    RECONNECT_BASE_MS: 1000,
    RECONNECT_MAX_MS: 15000
};
