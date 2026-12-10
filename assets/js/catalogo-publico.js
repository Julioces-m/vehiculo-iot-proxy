import { api } from "./api.js?v=54-demos-v4";

const catalog = document.getElementById("catalog");
const status = document.getElementById("guest-status");

function element(tag, text, className) {
    const node = document.createElement(tag);
    node.textContent = text ?? "";
    if (className) node.className = className;
    return node;
}

async function load() {
    try {
        const rows = await api.publicCatalog();

        catalog.replaceChildren();

        for (const unit of rows) {
            const column = element(
                "div", "", "col-md-6 col-lg-4"
            );

            const card = element("div", "", "card card-body h-100");

            card.append(
                element("h2", unit.nombre, "h5 text-warning"),
                element("p", unit.modelo),
                element("p", unit.descripcion),
                element(
                    "strong",
                    Number(unit.disponible) === 1
                        ? "Disponible"
                        : "Reservada"
                )
            );

            column.append(card);
            catalog.append(column);
        }

        if (!rows.length) {
            catalog.append(element(
                "p", "No hay unidades publicadas."
            ));
        }
    } catch (error) {
        catalog.textContent = error.message;
    }
}

document.getElementById("guest-form").onsubmit = async event => {
    event.preventDefault();

    const input = document.getElementById("token");
    const token = input.value.trim();

    input.value = "";
    status.textContent = "Verificando...";

    try {
        const result = await api.guestAccess(token);

        status.textContent =
            "Acceso autorizado a " + result.nombre +
            ". Solo consulta. Control fisico bloqueado.";

    } catch (error) {
        status.textContent = error.message;
    }
};

load();
