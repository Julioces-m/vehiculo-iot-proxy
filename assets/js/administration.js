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


function renderClientEditor(
    target, api, companyId, options, reload, client = null
) {
    const form = element(
        "form", undefined, "card card-body mb-3"
    );

    form.append(
        element(
            "h3",
            client ? "Editar cliente" : "Nuevo cliente",
            "h5 mb-3"
        )
    );

    const fields = [
        ["nombre", "Nombre", "text", true, 100],
        ["apellidos", "Apellidos", "text", false, 100],
        ["correo", "Correo electronico", "email", false, 150],
        ["telefono", "Telefono", "tel", false, 30]
    ];

    for (const [key, label, type, required, max] of fields) {
        const wrapper = element("label", undefined, "mb-3");

        wrapper.append(
            element("span", label, "form-label")
        );

        const input = element(
            "input", undefined, "form-control"
        );

        input.name = key;
        input.type = type;
        input.required = required;
        input.maxLength = max;
        input.value = client?.[key] ?? "";

        wrapper.append(input);
        form.append(wrapper);
    }

    const message = element("p", "", "small");
    message.setAttribute("role", "status");

    const actions = element("div", undefined, "d-flex gap-2");

    const save = element(
        "button", "Guardar cliente", "btn btn-warning"
    );

    save.type = "submit";

    const cancel = element(
        "button", "Cancelar", "btn btn-outline-secondary"
    );

    cancel.type = "button";
    cancel.onclick = () => form.remove();

    actions.append(save, cancel);
    form.append(message, actions);

    form.addEventListener("submit", async event => {
        event.preventDefault();

        if (save.disabled || options.signal.aborted) return;

        save.disabled = true;
        cancel.disabled = true;
        message.textContent = "Guardando...";

        const data = Object.fromEntries(
            new FormData(form)
        );

        for (const key of Object.keys(data)) {
            data[key] = data[key].trim() || null;
        }

        try {
            if (client) {
                await api.adminUpdateClient(
                    companyId,
                    client.id_cliente,
                    data,
                    options
                );
            } else {
                await api.adminCreateClient(
                    companyId,
                    data,
                    options
                );
            }

            if (!options.signal.aborted) reload();

        } catch (error) {
            if (options.signal.aborted) return;

            message.className = "alert alert-danger";
            message.textContent =
                error.message || "No se pudo guardar.";
        } finally {
            save.disabled = false;
            cancel.disabled = false;
        }
    });

    target.replaceChildren(form);
}


async function renderUserEditor(
    target, api, companyId, options, reload
) {
    const form = element(
        "form", undefined, "card card-body mb-3"
    );

    form.append(
        element("h3", "Nueva cuenta de acceso", "h5 mb-3")
    );

    const fields = [
        ["nombre", "Nombre", "text", true, 100],
        ["apellidos", "Apellidos", "text", false, 100],
        ["correo", "Correo electronico", "email", true, 150],
        ["password", "Contrasena inicial", "password", true, 128]
    ];

    for (const [key, label, type, required, max] of fields) {
        const wrapper = element("label", undefined, "mb-3");
        const input = element("input", undefined, "form-control");

        input.name = key;
        input.type = type;
        input.required = required;
        input.maxLength = max;

        if (key === "password") {
            input.minLength = 12;
            input.autocomplete = "new-password";
        }

        wrapper.append(
            element("span", label, "form-label"),
            input
        );

        form.append(wrapper);
    }

    const roleLabel = element("label", undefined, "mb-3");
    const role = element("select", undefined, "form-select");

    role.name = "rol";
    role.add(new Option("Cliente", "CLIENTE"));
    role.add(new Option("Operador", "OPERADOR"));

    roleLabel.append(
        element("span", "Rol comercial", "form-label"),
        role
    );

    const clientLabel = element("label", undefined, "mb-3");
    const clients = element("select", undefined, "form-select");

    clients.name = "id_cliente";
    clients.required = true;

    clients.add(
        new Option("Seleccionar cliente", "")
    );

    clientLabel.append(
        element("span", "Cliente asociado", "form-label"),
        clients
    );

    const message = element("p", "Cargando clientes...", "small");

    message.setAttribute("role", "status");

    const actions = element("div", undefined, "d-flex gap-2");

    const save = element(
        "button", "Crear usuario", "btn btn-warning"
    );

    save.type = "submit";
    save.disabled = true;

    const cancel = element(
        "button", "Cancelar", "btn btn-outline-secondary"
    );

    cancel.type = "button";
    cancel.onclick = () => form.remove();

    role.addEventListener("change", () => {
        const required = role.value === "CLIENTE";

        clientLabel.hidden = !required;
        clients.disabled = !required;
        clients.required = required;

        if (!required) clients.value = "";
    });

    actions.append(save, cancel);

    form.append(
        roleLabel, clientLabel, message, actions
    );

    target.replaceChildren(form);

    try {
        const rows = await api.adminClients(companyId, options);

        if (options.signal.aborted || !form.isConnected) return;

        for (const client of rows.filter(
            row => Number(row.activo) === 1
        )) {
            clients.add(
                new Option(
                    client.nombre,
                    String(client.id_cliente)
                )
            );
        }

        message.textContent =
            "Contrasena de al menos 12 caracteres.";

        save.disabled = false;

    } catch (error) {
        if (!options.signal.aborted) {
            message.textContent = error.message;
        }
        return;
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();

        if (save.disabled || options.signal.aborted) return;

        save.disabled = true;
        cancel.disabled = true;

        const data = Object.fromEntries(new FormData(form));

        data.id_cliente = data.rol === "CLIENTE"
            ? Number(data.id_cliente)
            : null;

        data.nombre = data.nombre.trim();
        data.apellidos = data.apellidos.trim() || null;
        data.correo = data.correo.trim();

        message.textContent = "Creando cuenta...";

        try {
            await api.adminCreateUser(
                companyId, data, options
            );

            form.elements.password.value = "";

            if (!options.signal.aborted) reload();

        } catch (error) {
            if (options.signal.aborted) return;

            message.className = "alert alert-danger";
            message.textContent =
                error.message || "No se pudo crear la cuenta.";

        } finally {
            save.disabled = false;
            cancel.disabled = false;
        }
    });
}


function renderUserManagement(
    target, api, companyId, options, reload, account, action
) {
    const form = element(
        "form", undefined, "card card-body mb-3"
    );

    const titles = {
        edit: "Editar usuario",
        password: "Cambiar contrasena",
        status: Number(account.activo) === 1
            ? "Desactivar usuario"
            : "Reactivar usuario"
    };

    form.append(
        element("h3", titles[action], "h5"),
        element("p", account.correo, "text-secondary")
    );

    function addField(name, label, value, type, required, max) {
        const wrapper = element("label", undefined, "mb-3");
        const input = element("input", undefined, "form-control");

        input.name = name;
        input.type = type;
        input.value = value ?? "";
        input.required = required;
        input.maxLength = max;

        if (type === "password") {
            input.minLength = 12;
            input.autocomplete = "new-password";
        }

        wrapper.append(
            element("span", label, "form-label"),
            input
        );

        form.append(wrapper);
    }

    if (action === "edit") {
        addField(
            "nombre", "Nombre", account.nombre,
            "text", true, 100
        );

        addField(
            "apellidos", "Apellidos", account.apellidos,
            "text", false, 100
        );
    }

    if (action === "password") {
        addField(
            "password", "Nueva contrasena", "",
            "password", true, 128
        );

        addField(
            "confirmacion", "Confirmar contrasena", "",
            "password", true, 128
        );

        form.append(element(
            "p",
            "Las sesiones anteriores seran revocadas.",
            "alert alert-warning"
        ));
    }

    if (action === "status") {
        form.append(element(
            "p",
            Number(account.activo) === 1
                ? "El usuario perdera el acceso y sus sesiones seran revocadas."
                : "El usuario podra iniciar sesion nuevamente.",
            "alert alert-warning"
        ));
    }

    const message = element("p", "", "small");
    message.setAttribute("role", "status");

    const actions = element(
        "div", undefined, "d-flex gap-2"
    );

    const save = element(
        "button",
        action === "status" ? "Confirmar" : "Guardar cambios",
        "btn btn-warning"
    );

    save.type = "submit";

    const cancel = element(
        "button", "Cancelar", "btn btn-outline-secondary"
    );

    cancel.type = "button";
    cancel.onclick = () => form.remove();

    actions.append(save, cancel);
    form.append(message, actions);

    form.addEventListener("submit", async event => {
        event.preventDefault();

        if (save.disabled || options.signal.aborted) return;

        const values = Object.fromEntries(new FormData(form));

        if (action === "password" &&
            values.password !== values.confirmacion) {

            message.textContent =
                "Las contrasenas no coinciden.";
            return;
        }

        save.disabled = true;
        cancel.disabled = true;
        message.textContent = "Procesando...";

        try {
            if (action === "edit") {
                await api.adminUpdateUser(
                    companyId,
                    account.id_usuario,
                    {
                        nombre: values.nombre.trim(),
                        apellidos: values.apellidos.trim() || null
                    },
                    options
                );
            }

            if (action === "password") {
                await api.adminChangeUserPassword(
                    companyId,
                    account.id_usuario,
                    { password: values.password },
                    options
                );

                form.reset();
            }

            if (action === "status") {
                await api.adminSetUserStatus(
                    companyId,
                    account.id_usuario,
                    { activo: Number(account.activo) !== 1 },
                    options
                );
            }

            if (!options.signal.aborted) reload();

        } catch (error) {
            if (!options.signal.aborted) {
                message.className = "alert alert-danger";
                message.textContent =
                    error.message || "No se pudo completar la operacion.";
            }
        } finally {
            save.disabled = false;
            cancel.disabled = false;
        }
    });

    target.replaceChildren(form);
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

                if (key === "usuarios") {
                    const editor = element("div");
                    const selectedCompany = companyId;

                    const create = element(
                        "button",
                        "+ Nuevo usuario",
                        "btn btn-warning mb-3"
                    );

                    create.type = "button";

                    create.onclick = () => renderUserEditor(
                        editor, api, selectedCompany,
                        options, () => render(user, key)
                    );

                    target.append(create, editor);
                }

                if (key === "clientes") {
                    const editor = element("div");
                    const selectedCompany = companyId;
                    const reload = () => render(user, key);

                    const create = element(
                        "button",
                        "+ Nuevo cliente",
                        "btn btn-warning mb-3"
                    );

                    create.type = "button";

                    create.onclick = () => renderClientEditor(
                        editor, api, selectedCompany,
                        options, reload
                    );

                    target.append(create, editor);
                }

                renderTable(
                    target,
                    rows,
                    config.columns
                );

                if (key === "usuarios") {
                    const editor = target.firstElementChild.nextElementSibling;
                    const selectedCompany = companyId;
                    const table = target.querySelector("table");

                    table.tHead.rows[0].append(
                        element("th", "Acciones")
                    );

                    const counts = new Map();

                    for (const account of rows) {
                        counts.set(
                            account.id_usuario,
                            (counts.get(account.id_usuario) || 0) + 1
                        );
                    }

                    rows.forEach((account, index) => {
                        const cell = table.tBodies[0]
                            .rows[index].insertCell();

                        if (
                            !["CLIENTE", "OPERADOR"].includes(account.rol)
                            || account.id_usuario === user.id_usuario
                            || counts.get(account.id_usuario) !== 1
                        ) {
                            cell.textContent = "Cuenta protegida";
                            return;
                        }

                        const controls = element(
                            "div", undefined, "d-flex flex-wrap gap-2"
                        );

                        const buttons = [
                            ["Editar", "edit", "btn-outline-warning"],
                            ["Contrasena", "password", "btn-outline-secondary"],
                            [
                                Number(account.activo) === 1
                                    ? "Desactivar" : "Reactivar",
                                "status",
                                Number(account.activo) === 1
                                    ? "btn-outline-danger" : "btn-outline-success"
                            ]
                        ];

                        for (const [label, action, style] of buttons) {
                            const button = element(
                                "button",
                                label,
                                "btn btn-sm " + style
                            );

                            button.type = "button";

                            button.onclick = () => renderUserManagement(
                                editor, api, selectedCompany,
                                options, () => render(user, key),
                                account, action
                            );

                            controls.append(button);
                        }

                        cell.append(controls);
                    });

                    if (!rows.length) {
                        table.tBodies[0].rows[0].cells[0].colSpan =
                            config.columns.length + 1;
                    }
                }

                if (key === "clientes") {
                    const editor = target.firstElementChild.nextElementSibling;
                    const selectedCompany = companyId;

                    const table = target.querySelector("table");
                    const header = table.tHead.rows[0];

                    header.append(element("th", "Acciones"));

                    rows.forEach((client, index) => {
                        const cell = table.tBodies[0]
                            .rows[index].insertCell();

                        const edit = element(
                            "button",
                            "Editar",
                            "btn btn-sm btn-outline-warning"
                        );

                        edit.type = "button";

                        edit.onclick = () => renderClientEditor(
                            editor,
                            api,
                            selectedCompany,
                            options,
                            () => render(user, key),
                            client
                        );

                        cell.append(edit);
                    });

                    if (!rows.length) {
                        table.tBodies[0].rows[0].cells[0].colSpan =
                            config.columns.length + 1;
                    }
                }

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
