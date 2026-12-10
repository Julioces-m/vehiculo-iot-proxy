import { isAdministrator } from "./state.js";

const sections = {
    permisos: "Permisos individuales",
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

    catalogo: {
        method: "adminCatalog",
        columns: [
            ["ID", "id_vehiculo"],
            ["Unidad", "nombre"],
            ["Modelo", "modelo"],
            ["Estado", "estado_comercial"],
            ["Publicado", "visible_catalogo"]
        ]
    },

    invitados: {
        method: "adminGuests",
        columns: [
            ["ID", "id_sesion_invitado"],
            ["Unidad", "unidad"],
            ["Creacion", "fecha_creacion"],
            ["Expiracion", "fecha_expiracion"],
            ["Estado", "estado"]
        ]
    },


    demos: {
        method: "adminDemos",
        columns: [
            ["ID", "id_demo"],
            ["Secuencia", "nombre"],
            ["Unidad", "unidad"],
            ["Visibilidad", "tipo_visibilidad"],
            ["Pasos", "pasos"],
            ["Duracion (ms)", "duracion_ms"],
            ["Activo", "activo"]
        ]
    },


    permisos: {
        method: "adminUnitPermissions",
        columns: [
            ["Usuario", "usuario"],
            ["Unidad", "unidad"],
            ["Control", "puede_controlar"],
            ["Monitoreo", "puede_monitorear"],
            ["Historial", "puede_ver_historial"],
            ["Demos", "puede_ejecutar_demos"]
        ]
    },


    modelos: {
        method: "adminModels",
        columns: [
            ["ID", "id_modelo"],
            ["Modelo", "nombre"],
            ["Fabricante", "fabricante"],
            ["Descripcion", "descripcion"],
            ["Microcontrolador", "microcontrolador"],
            ["Capacidades", "capacidades"],
            ["Estado", "activo"]
        ]
    },

    capacidades: {
        method: "adminCapabilities",
        columns: [
            ["Modelo", "modelo"],
            ["Codigo", "codigo_comando"],
            ["Comando", "nombre"],
            ["Estado", "activo"]
        ]
    },

    roles: {
        method: "adminRoles",
        columns: [
            ["Rol", "rol"],
            ["Alcance", "alcance"],
            ["Permiso", "permiso"]
        ]
    },

    auditoria: {
        method: "adminAudit",
        columns: [
            ["ID", "id_auditoria"],
            ["Fecha", "fecha_evento"],
            ["Usuario", "usuario"],
            ["Accion", "accion"],
            ["Modulo", "modulo"],
            ["Entidad", "entidad"],
            ["ID recurso", "id_entidad"]
        ]
    },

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


async function renderCommercialEditor(
    target, api, companyId, options, reload, action
) {
    const form = element("form", undefined, "card card-body mb-3");

    const titles = {
        unit: "Registrar unidad",
        sale: "Registrar venta",
        permissions: "Permisos individuales"
    };

    form.append(element("h3", titles[action], "h5"));

    const message = element("p", "Cargando...", "small");
    message.setAttribute("role", "status");

    const fields = element("div");

    function field(label, input) {
        const wrapper = element("label", undefined, "d-block mb-3");
        wrapper.append(
            element("span", label, "form-label"),
            input
        );
        fields.append(wrapper);
    }

    function input(name, label, max) {
        const node = element("input", undefined, "form-control");
        node.name = name;
        node.required = true;
        node.maxLength = max;
        field(label, node);
        return node;
    }

    function select(name, label, rows, idKey, nameKey) {
        const node = element("select", undefined, "form-select");

        node.name = name;
        node.required = true;
        node.add(new Option("Seleccionar", ""));

        for (const row of rows) {
            node.add(new Option(
                row[nameKey],
                String(row[idKey])
            ));
        }

        field(label, node);
        return node;
    }

    function check(name, label) {
        const node = element(
            "input", undefined, "form-check-input me-2"
        );

        node.name = name;
        node.type = "checkbox";

        const wrapper = element("label", undefined, "d-block mb-3");
        wrapper.append(node, document.createTextNode(label));
        fields.append(wrapper);

        return node;
    }

    const save = element(
        "button", "Guardar", "btn btn-warning"
    );

    save.type = "submit";
    save.disabled = true;

    const cancel = element(
        "button", "Cancelar", "btn btn-outline-secondary"
    );

    cancel.type = "button";
    cancel.onclick = () => form.remove();

    const actions = element("div", undefined, "d-flex gap-2");
    actions.append(save, cancel);

    form.append(fields, message, actions);
    target.replaceChildren(form);

    try {
        if (action === "unit") {
            const models = await api.adminModels(companyId, options);

            if (options.signal.aborted || !form.isConnected) return;

            input("nombre", "Nombre de la unidad", 80);
            input("numero_serie", "Numero de serie", 96);

            select(
                "id_modelo", "Modelo",
                models.filter(m =>
                    Number(m.activo) === 1 &&
                    Number(m.capacidades) > 0
                ),
                "id_modelo", "nombre"
            );
        }

        if (action === "sale") {
            const [units, clients] = await Promise.all([
                api.adminUnits(companyId, options),
                api.adminClients(companyId, options)
            ]);

            if (options.signal.aborted || !form.isConnected) return;

            select(
                "id_vehiculo", "Unidad disponible",
                units.filter(v =>
                    Number(v.activo) === 1 &&
                    v.estado_comercial === "DISPONIBLE"
                ),
                "id_vehiculo", "nombre"
            );

            select(
                "id_cliente", "Comprador",
                clients.filter(c => Number(c.activo) === 1),
                "id_cliente", "nombre"
            );
        }

        if (action === "permissions") {
            const [units, users] = await Promise.all([
                api.adminUnits(companyId, options),
                api.adminUsers(companyId, options)
            ]);

            if (options.signal.aborted || !form.isConnected) return;

            select(
                "id_vehiculo", "Unidad",
                units.filter(v => Number(v.activo) === 1),
                "id_vehiculo", "nombre"
            );

            select(
                "id_usuario", "Usuario",
                users.filter(u =>
                    Number(u.activo) === 1 &&
                    ["CLIENTE", "OPERADOR"].includes(u.rol)
                ),
                "id_usuario", "nombre"
            );

            check("monitoreo", "Permitir monitoreo");
            check("historial", "Permitir historial");

            fields.append(element(
                "p",
                "Control fisico y demos permanecen bloqueados.",
                "alert alert-warning"
            ));
        }

        save.disabled = false;
        message.textContent = "";

    } catch (error) {
        if (!options.signal.aborted) {
            message.textContent = error.message;
        }
        return;
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();

        if (save.disabled || options.signal.aborted) return;

        const data = Object.fromEntries(new FormData(form));

        for (const key of Object.keys(data)) {
            if (key.startsWith("id_")) {
                data[key] = Number(data[key]);
            }
        }

        if (action === "permissions") {
            data.monitoreo = form.elements.monitoreo.checked;
            data.historial = form.elements.historial.checked;
        }

        if (action === "sale" &&
            !window.confirm("Confirmar la venta de esta unidad?")) {
            return;
        }

        save.disabled = true;
        cancel.disabled = true;
        message.textContent = "Guardando...";

        try {
            const methods = {
                unit: "adminCreateUnit",
                sale: "adminSellUnit",
                permissions: "adminUpdateUnitPermissions"
            };

            await api[methods[action]](
                companyId, data, options
            );

            if (!options.signal.aborted) reload();

        } catch (error) {
            if (!options.signal.aborted) {
                message.className = "alert alert-danger";
                message.textContent =
                    error.message || "No fue posible guardar.";
            }
        } finally {
            save.disabled = false;
            cancel.disabled = false;
        }
    });
}


async function renderDemoEditor(
    target, api, companyId, options, reload, demoId = null
) {
    const form = element(
        "form", undefined, "card card-body mb-3"
    );

    form.append(element(
        "h3",
        demoId ? "Editar secuencia" : "Nueva secuencia",
        "h5"
    ));

    const vehicle = element("select", undefined, "form-select");
    vehicle.required = true;

    const name = element("input", undefined, "form-control");
    name.required = true;
    name.maxLength = 80;

    const description = element(
        "textarea", undefined, "form-control"
    );

    description.maxLength = 255;

    for (const [label, node] of [
        ["Unidad", vehicle],
        ["Nombre de la demo", name],
        ["Descripcion", description]
    ]) {
        const wrapper = element("label", undefined, "mb-3");
        wrapper.append(
            element("span", label, "form-label"), node
        );
        form.append(wrapper);
    }

    const stepArea = element("div");

    const add = element(
        "button",
        "+ Agregar movimiento",
        "btn btn-outline-warning mb-3"
    );

    add.type = "button";
    add.disabled = true;

    const total = element("p", "Duracion: 0 s");

    const message = element("p", "Cargando...", "small");
    message.setAttribute("role", "status");

    const save = element(
        "button", "Guardar secuencia", "btn btn-warning"
    );

    save.type = "submit";
    save.disabled = true;

    const cancel = element(
        "button", "Cancelar", "btn btn-outline-secondary"
    );

    cancel.type = "button";
    cancel.onclick = () => form.remove();

    const actions = element("div", undefined, "d-flex gap-2");
    actions.append(save, cancel);

    form.append(
        stepArea, add, total, message, actions
    );

    target.replaceChildren(form);

    let commands = [];
    let steps = [];
    let loading = 0;
    let busy = false;

    const alive = () =>
        form.isConnected && !options.signal.aborted;

    function updateTotal() {
        const ms = steps.reduce(
            (sum, s) => sum + s.duracion_ms + s.pausa_ms, 0
        );

        total.textContent =
            "Duracion total: " + (ms / 1000).toFixed(2) + " s";
    }

    function renderSteps() {
        stepArea.replaceChildren();

        steps.forEach((step, index) => {
            const row = element(
                "div", undefined, "border rounded p-3 mb-2"
            );

            row.append(element("strong", "Paso " + (index + 1)));

            const command = element(
                "select", undefined, "form-select my-2"
            );

            command.required = true;

            for (const c of commands) {
                command.add(
                    new Option(c.nombre, String(c.id_comando))
                );
            }

            command.value = String(step.id_comando);

            command.onchange = () => {
                step.id_comando = Number(command.value);
            };

            row.append(command);

            for (const [key, label, min] of [
                ["duracion_ms", "Duracion (ms)", 100],
                ["pausa_ms", "Pausa (ms)", 0]
            ]) {
                const wrapper = element(
                    "label", undefined, "d-block mb-2"
                );

                const input = element(
                    "input", undefined, "form-control"
                );

                input.type = "number";
                input.min = min;
                input.max = 10000;
                input.step = 1;
                input.required = true;
                input.value = step[key];

                input.oninput = () => {
                    step[key] = Number(input.value);
                    updateTotal();
                };

                wrapper.append(
                    element("span", label),
                    input
                );

                row.append(wrapper);
            }

            const controls = element(
                "div", undefined, "d-flex gap-2"
            );

            for (const [label, direction] of [
                ["Subir", -1], ["Bajar", 1]
            ]) {
                const button = element(
                    "button", label,
                    "btn btn-sm btn-outline-secondary"
                );

                button.type = "button";

                button.disabled =
                    index + direction < 0 ||
                    index + direction >= steps.length;

                button.onclick = () => {
                    if (busy) return;

                    const next = index + direction;

                    [steps[index], steps[next]] =
                        [steps[next], steps[index]];

                    renderSteps();
                };

                controls.append(button);
            }

            const remove = element(
                "button", "Eliminar",
                "btn btn-sm btn-outline-danger"
            );

            remove.type = "button";

            remove.onclick = () => {
                if (busy) return;
                steps.splice(index, 1);
                renderSteps();
            };

            controls.append(remove);

            row.append(controls);
            stepArea.append(row);
        });

        updateTotal();
        save.disabled = busy || steps.length === 0;
        add.disabled = busy || !commands.length ||
            steps.length >= 30;
    }

    async function loadCommands(initialSteps = []) {
        const requestId = ++loading;

        save.disabled = true;
        add.disabled = true;
        steps = [];
        commands = [];
        renderSteps();

        if (!vehicle.value) return;

        try {
            const rows = await api.adminDemoCommands(
                companyId,
                Number(vehicle.value),
                options
            );

            if (!alive() || requestId !== loading) return;

            commands = rows;
            steps = initialSteps.map(s => ({
                id_comando: s.id_comando,
                duracion_ms: s.duracion_ms,
                pausa_ms: s.pausa_ms
            }));

            message.textContent = commands.length
                ? "Secuencia en borrador. Ejecucion bloqueada."
                : "Sin comandos compatibles.";

            renderSteps();

        } catch (error) {
            if (alive() && requestId === loading) {
                message.textContent = error.message;
            }
        }
    }

    try {
        const units = await api.adminUnits(companyId, options);

        if (!alive()) return;

        vehicle.add(new Option("Seleccionar unidad", ""));

        for (const unit of units.filter(
            v => Number(v.activo) === 1
        )) {
            vehicle.add(new Option(
                unit.nombre, String(unit.id_vehiculo)
            ));
        }

        if (demoId) {
            const demo = await api.adminDemoDetail(
                companyId, demoId, options
            );

            if (!alive()) return;

            vehicle.value = String(demo.id_vehiculo);
            vehicle.disabled = true;
            name.value = demo.nombre;
            description.value = demo.descripcion ?? "";

            await loadCommands(demo.pasos);
        } else {
            message.textContent = "Selecciona una unidad.";
        }

    } catch (error) {
        if (alive()) message.textContent = error.message;
        return;
    }

    vehicle.onchange = () => loadCommands();

    add.onclick = () => {
        if (busy || !commands.length || steps.length >= 30) {
            return;
        }

        steps.push({
            id_comando: commands[0].id_comando,
            duracion_ms: 500,
            pausa_ms: 200
        });

        renderSteps();
    };

    form.onsubmit = async event => {
        event.preventDefault();

        if (!alive() || busy || !steps.length) return;

        busy = true;
        save.disabled = true;
        add.disabled = true;
        cancel.disabled = true;

        const body = {
            id_vehiculo: Number(vehicle.value),
            nombre: name.value.trim(),
            descripcion: description.value.trim() || null,
            pasos: steps.map(s => ({...s}))
        };

        message.textContent = "Guardando secuencia...";

        try {
            await api.adminSaveDemo(
                companyId, body, demoId, options
            );

            if (alive()) reload();

        } catch (error) {
            if (alive()) {
                message.className = "alert alert-danger";
                message.textContent = error.message;
            }
        } finally {
            busy = false;
            cancel.disabled = false;

            if (alive()) renderSteps();
        }
    };
}


function renderGuestActions(
    target, api, companyId, options, reload, key, rows
) {
    const table = target.querySelector("table");

    const notice = element("div");
    target.prepend(notice);

    table.tHead.rows[0].append(
        element("th", "Acciones")
    );

    let busy = false;

    async function perform(callback, refresh = true) {
        if (busy || options.signal.aborted) return;

        busy = true;
        notice.replaceChildren();

        try {
            const result = await callback();

            if (options.signal.aborted) return;

            if (refresh) reload();

            return result;

        } catch (error) {
            if (!options.signal.aborted) {
                notice.append(element(
                    "p",
                    error.message,
                    "alert alert-danger"
                ));
            }
        } finally {
            busy = false;
        }
    }

    function button(cell, label, style, handler) {
        const node = element(
            "button",
            label,
            "btn btn-sm me-2 mb-1 " + style
        );

        node.type = "button";
        node.onclick = handler;
        cell.append(node);
    }

    rows.forEach((row, index) => {
        const cell = table.tBodies[0]
            .rows[index].insertCell();

        if (key === "catalogo") {
            const visible =
                Number(row.visible_catalogo) === 1;

            if (
                !visible &&
                !["DISPONIBLE", "EXHIBICION"]
                    .includes(row.estado_comercial)
            ) {
                cell.textContent = "No disponible";
                return;
            }

            button(
                cell,
                visible ? "Ocultar" : "Publicar",
                "btn-outline-warning",
                () => {
                    if (visible && !confirm(
                        "Ocultar y revocar accesos de invitados?"
                    )) return;

                    perform(() => api.adminPublish(
                        companyId,
                        {
                            id_vehiculo: row.id_vehiculo,
                            visible: !visible
                        },
                        options
                    ));
                }
            );

            if (visible) {
                button(
                    cell,
                    "Generar acceso",
                    "btn-outline-success",
                    async () => {
                        const value = prompt(
                            "Duracion del acceso (1-30 minutos)",
                            "5"
                        );

                        if (value === null) return;

                        const minutos = Number(value);

                        if (
                            !Number.isInteger(minutos)
                            || minutos < 1
                            || minutos > 30
                        ) {
                            alert("Duracion invalida");
                            return;
                        }

                        const result = await perform(
                            () => api.adminCreateGuest(
                                companyId,
                                {
                                    id_vehiculo: row.id_vehiculo,
                                    minutos
                                },
                                options
                            ),
                            false
                        );

                        if (!result) return;

                        notice.append(element(
                            "p",
                            "Acceso temporal generado. Copia el token ahora.",
                            "alert alert-success"
                        ));

                        const token = element(
                            "input",
                            undefined,
                            "form-control mb-2"
                        );

                        token.value = result.token;
                        token.readOnly = true;

                        token.onclick = () => token.select();

                        notice.append(
                            token,
                            element(
                                "p",
                                "Expira: " + result.fecha_expiracion,
                                "text-secondary"
                            )
                        );
                    }
                );
            }
        }

        if (key === "invitados") {
            if (row.estado !== "ACTIVA") {
                cell.textContent = "-";
                return;
            }

            button(
                cell,
                "Revocar",
                "btn-outline-danger",
                () => {
                    if (!confirm("Revocar este acceso?")) return;

                    perform(() => api.adminRevokeGuest(
                        companyId,
                        row.id_sesion_invitado,
                        options
                    ));
                }
            );
        }
    });

    if (!rows.length) {
        table.tBodies[0].rows[0].cells[0].colSpan =
            tables[key].columns.length + 1;
    }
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

                if (key === "demos") {
                    const editor = element("div");
                    const selectedCompany = companyId;

                    const button = element(
                        "button",
                        "+ Nueva demo",
                        "btn btn-warning mb-3"
                    );

                    button.type = "button";

                    button.onclick = () => renderDemoEditor(
                        editor, api, selectedCompany,
                        options, () => render(user, key)
                    );

                    target.append(button, editor);
                }

                if (
                    key === "unidades" ||
                    key === "asignaciones" ||
                    key === "permisos"
                ) {
                    const editor = element("div");
                    const selectedCompany = companyId;

                    const action = {
                        unidades: "unit",
                        asignaciones: "sale",
                        permisos: "permissions"
                    }[key];

                    const labels = {
                        unit: "+ Nueva unidad",
                        sale: "+ Registrar venta",
                        permissions: "Modificar permisos"
                    };

                    const button = element(
                        "button", labels[action],
                        "btn btn-warning mb-3"
                    );

                    button.type = "button";

                    button.onclick = () => renderCommercialEditor(
                        editor, api, selectedCompany,
                        options, () => render(user, key),
                        action
                    );

                    target.append(button, editor);
                }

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

                if (key === "asignaciones") {
                    const table = target.querySelector("table");
                    const selectedCompany = companyId;

                    table.tHead.rows[0].append(
                        element("th", "Acciones")
                    );

                    rows.forEach((assignment, index) => {
                        const cell = table.tBodies[0]
                            .rows[index].insertCell();

                        if (assignment.estado !== "ACTIVA") {
                            cell.textContent = "Finalizada";
                            return;
                        }

                        const button = element(
                            "button",
                            "Finalizar",
                            "btn btn-sm btn-outline-danger"
                        );

                        button.type = "button";

                        button.onclick = async () => {
                            if (button.disabled ||
                                options.signal.aborted) return;

                            if (!confirm(
                                "Finalizar la asignacion y retirar los accesos?"
                            )) return;

                            button.disabled = true;

                            try {
                                await api.adminFinishAssignment(
                                    selectedCompany,
                                    assignment.id_asignacion,
                                    options
                                );

                                if (!options.signal.aborted) {
                                    render(user, key);
                                }

                            } catch (error) {
                                if (!options.signal.aborted) {
                                    alert(error.message);
                                    button.disabled = false;
                                }
                            }
                        };

                        cell.append(button);
                    });

                    if (!rows.length) {
                        table.tBodies[0].rows[0].cells[0].colSpan =
                            config.columns.length + 1;
                    }
                }

                if (key === "catalogo" || key === "invitados") {
                    renderGuestActions(
                        target, api, companyId,
                        options, () => render(user, key),
                        key, rows
                    );
                }

                if (key === "demos") {
                    const editor = target.firstElementChild.nextElementSibling;
                    const table = target.querySelector("table");
                    const selectedCompany = companyId;

                    table.tHead.rows[0].append(
                        element("th", "Acciones")
                    );

                    rows.forEach((demo, index) => {
                        const cell = table.tBodies[0]
                            .rows[index].insertCell();

                        if (Number(demo.activo) === 1) {
                            cell.textContent = "Protegida";
                            return;
                        }

                        const edit = element(
                            "button",
                            "Editar secuencia",
                            "btn btn-sm btn-outline-warning"
                        );

                        edit.type = "button";

                        edit.onclick = () => renderDemoEditor(
                            editor, api, selectedCompany,
                            options, () => render(user, key),
                            demo.id_demo
                        );

                        cell.append(edit);
                    });

                    if (!rows.length) {
                        table.tBodies[0].rows[0].cells[0].colSpan =
                            config.columns.length + 1;
                    }
                }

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
