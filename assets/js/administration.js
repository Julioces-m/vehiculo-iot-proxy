import { isAdministrator } from "./state.js";

const sections = {
    dashboard: "Dashboard",
    modelos: "Modelos comerciales",
    unidades: "Unidades",
    clientes: "Clientes",
    usuarios: "Usuarios",
    asignaciones: "Asignaciones",
    roles: "Roles y permisos",
    capacidades: "Capacidades y comandos",
    demos: "Editor de demos",
    catalogo: "Catalogo publico",
    invitados: "Sesiones de invitados",
    auditoria: "Auditoria"
};

const tables = {
    usuarios: {
        method: "adminUsers",
        columns: [
            ["ID", "id_usuario"],
            ["Nombre", "nombre"],
            ["Correo", "correo"],
            ["Rol", "rol"],
            ["Activo", "activo"]
        ]
    },

    clientes: {
        method: "adminClients",
        columns: [
            ["ID", "id_cliente"],
            ["Nombre", "nombre"],
            ["Correo", "correo"],
            ["Telefono", "telefono"],
            ["Activo", "activo"]
        ]
    },

    unidades: {
        method: "adminUnits",
        columns: [
            ["ID", "id_vehiculo"],
            ["Unidad", "nombre"],
            ["Modelo", "modelo"],
            ["Serie", "numero_serie"],
            ["Estado comercial", "estado_comercial"],
            ["Activo", "activo"]
        ]
    },

    asignaciones: {
        method: "adminAssignments",
        columns: [
            ["ID", "id_asignacion"],
            ["Vehiculo", "vehiculo"],
            ["Cliente", "cliente"],
            ["Estado", "estado"],
            ["Inicio", "fecha_inicio"],
            ["Fin", "fecha_fin"]
        ]
    }
};

function element(tag, text, className) {
    const node = document.createElement(tag);

    if (text !== undefined) {
        node.textContent = String(text);
    }

    if (className) {
        node.className = className;
    }

    return node;
}

function renderTable(target, rows, columns) {
    const wrapper = element("div", undefined, "table-responsive");
    const table = element("table", undefined, "table table-hover align-middle");

    const head = table.createTHead().insertRow();

    for (const [label] of columns) {
        const th = element("th", label);
        th.scope = "col";
        head.append(th);
    }

    const body = table.createTBody();

    for (const item of rows) {
        const row = body.insertRow();

        for (const [, key] of columns) {
            let value = item[key];

            if (key === "activo") {
                value = Number(value) === 1
                    ? "Activo"
                    : "Inactivo";
            }

            row.insertCell().textContent =
                value == null ? "-" : String(value);
        }
    }

    if (!rows.length) {
        const cell = body.insertRow().insertCell();
        cell.colSpan = columns.length;
        cell.textContent = "No hay registros disponibles.";
    }

    wrapper.append(table);
    target.append(wrapper);
}

function renderDashboard(target, data) {
    const grid = element("div", undefined, "row g-3 mb-4");

    const indicators = [
        ["Usuarios activos", data.usuarios],
        ["Clientes activos", data.clientes],
        ["Unidades activas", data.unidades],
        ["Asignaciones activas", data.asignaciones]
    ];

    for (const [label, value] of indicators) {
        const column = element(
            "div",
            undefined,
            "col-6 col-lg-3"
        );

        const card = element(
            "div",
            undefined,
            "card h-100"
        );

        const body = element(
            "div",
            undefined,
            "card-body"
        );

        body.append(
            element("small", label, "text-secondary"),
            element("h2", value ?? "-", "mt-2 mb-0 text-warning")
        );

        card.append(body);
        column.append(card);
        grid.append(column);
    }

    target.append(grid);
}

export function createAdministration(api) {
    const nav = document.getElementById("admin-navigation");
    const content = document.getElementById("admin-content");
    const sidebar = document.getElementById("admin-sidebar");

    const links = new Map();
    const mobile = matchMedia("(max-width: 767px)");

    let currentRequest = null;
    let companyId = null;
    let userId = null;

    sidebar.open = !mobile.matches;

    mobile.addEventListener("change", event => {
        sidebar.open = !event.matches;
    });

    nav.replaceChildren();

    for (const [key, name] of Object.entries(sections)) {
        const link = element("a", name, "nav-link");

        link.href = key === "dashboard"
            ? "#/administracion"
            : "#/administracion/" + key;

        nav.append(link);
        links.set(key, link);
    }

    nav.addEventListener("click", event => {
        if (event.target.closest("a") && mobile.matches) {
            sidebar.open = false;
        }
    });

    function clear() {
        currentRequest?.abort();
        currentRequest = null;
        companyId = null;
        userId = null;
        content.replaceChildren();
    }

    async function render(user, section) {
        currentRequest?.abort();

        const controller = new AbortController();

        currentRequest = controller;

        const options = {
            signal: controller.signal
        };

        const valid = () =>
            currentRequest === controller &&
            !controller.signal.aborted;

        if (userId !== user?.id_usuario) {
            companyId = null;
            userId = user?.id_usuario;
        }

        const key = Object.hasOwn(sections, section)
            ? section
            : "dashboard";

        for (const [name, link] of links) {
            if (name === key) {
                link.setAttribute("aria-current", "page");
            } else {
                link.removeAttribute("aria-current");
            }
        }

        const heading = element("h2", sections[key]);
        heading.id = "admin-section-title";

        content.replaceChildren(heading);

        if (!isAdministrator(user)) {
            content.append(
                element(
                    "p",
                    "Tu cuenta no tiene acceso administrativo.",
                    "alert alert-warning"
                )
            );

            return;
        }

        const status = element(
            "p",
            "Consultando informacion...",
            "text-secondary"
        );

        status.setAttribute("role", "status");

        content.append(status);

        try {
            const companies = await api.adminCompanies(options);

            if (!valid()) return;

            if (!Array.isArray(companies)) {
                throw new Error("Respuesta de empresas invalida.");
            }

            if (!companies.length) {
                status.textContent =
                    "No hay empresas autorizadas para esta cuenta.";
                return;
            }

            if (!companies.some(c =>
                Number(c.id_empresa) === companyId
            )) {
                companyId = Number(companies[0].id_empresa);
            }

            const toolbar = element(
                "div",
                undefined,
                "d-flex flex-wrap gap-2 align-items-center mb-4"
            );

            const selector = element(
                "select",
                undefined,
                "form-select"
            );

            selector.setAttribute("aria-label", "Empresa");
            selector.style.maxWidth = "320px";

            for (const company of companies) {
                selector.add(
                    new Option(
                        company.nombre,
                        String(company.id_empresa)
                    )
                );
            }

            selector.value = String(companyId);

            selector.addEventListener("change", () => {
                companyId = Number(selector.value);
                render(user, key);
            });

            const refresh = element(
                "button",
                "Actualizar",
                "btn btn-outline-warning"
            );

            refresh.type = "button";

            refresh.addEventListener("click", () => {
                render(user, key);
            });

            toolbar.append(selector, refresh);
            content.insertBefore(toolbar, status);

            const target = element("div");
            content.append(target);

            if (key === "dashboard") {
                const data = await api.adminDashboard(
                    companyId,
                    options
                );

                if (!valid()) return;

                renderDashboard(target, data);

                const units = await api.adminUnits(
                    companyId,
                    options
                );

                if (!valid()) return;

                target.append(
                    element("h3", "Inventario comercial", "h5")
                );

                renderTable(
                    target,
                    units,
                    tables.unidades.columns
                );

            } else if (tables[key]) {
                const config = tables[key];

                const rows = await api[config.method](
                    companyId,
                    options
                );

                if (!valid()) return;

                renderTable(
                    target,
                    rows,
                    config.columns
                );

            } else {
                target.append(
                    element(
                        "p",
                        "Modulo pendiente de implementacion.",
                        "alert alert-secondary"
                    )
                );
            }

            if (valid()) {
                status.textContent = "Informacion actualizada";
            }

        } catch (error) {
            if (!valid()) return;

            status.className = "alert alert-danger";

            status.textContent =
                error.message || "No se pudo consultar la API.";

            content.querySelectorAll("table").forEach(
                table => table.remove()
            );
        }
    }

    render.clear = clear;

    return render;
}
