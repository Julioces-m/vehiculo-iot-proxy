import { isAdministrator } from "./state.js";

const sections = {
  dashboard: ["Dashboard", "Indicadores administrativos y estado del inventario.", ["Indicador", "Estado"]],
  modelos: ["Modelos comerciales", "Ficha comercial y estado de cada modelo.", ["Modelo", "Descripción", "Estado"]],
  unidades: ["Unidades físicas", "Inventario de unidades asociado a un modelo y una empresa.", ["Unidad", "Modelo", "Cliente", "Estado"]],
  clientes: ["Clientes", "Empresas compradoras y estado de sus cuentas.", ["Cliente", "Contacto", "Estado"]],
  usuarios: ["Usuarios", "Identidad, acceso y vigencia de las cuentas.", ["Usuario", "Correo", "Estado"]],
  asignaciones: ["Asignaciones", "Acceso explícito de usuarios a unidades físicas.", ["Usuario", "Unidad", "Permisos"]],
  roles: ["Roles y permisos", "Permisos globales, empresariales y por recurso.", ["Rol", "Alcance", "Permisos"]],
  capacidades: ["Capacidades y comandos", "Capacidades del modelo y comandos habilitados por unidad.", ["Modelo o unidad", "Capacidad", "Comando"]],
  demos: ["Editor de demos", "Secuencias de fábrica y privadas con pasos ordenados.", ["Secuencia", "Visibilidad", "Pasos", "Duración"]],
  catalogo: ["Catálogo público", "Modelos y unidades disponibles para exhibición.", ["Modelo", "Visibilidad", "Disponibilidad"]],
  invitados: ["Sesiones de invitados", "Reservas temporales, vigencia y liberación de unidades.", ["Unidad", "Caducidad", "Estado"]],
  auditoria: ["Auditoría", "Registro de cambios administrativos y de asignación.", ["Fecha y hora", "Actor", "Acción", "Recurso"]]
};

export function createAdministration() {
  const nav = document.getElementById("admin-navigation");
  const content = document.getElementById("admin-content");
  const sidebar = document.getElementById("admin-sidebar");
  const links = new Map();
  const mobile = matchMedia("(max-width: 767px)");
  sidebar.open = !mobile.matches;
  mobile.addEventListener("change", event => { sidebar.open = !event.matches; });

  for (const [key, [name]] of Object.entries(sections)) {
    const link = document.createElement("a");
    link.className = "nav-link";
    link.href = key === "dashboard" ? "#/administracion" : `#/administracion/${key}`;
    link.textContent = name;
    nav.append(link);
    links.set(key, link);
  }

  nav.addEventListener("click", event => {
    if (event.target.closest("a") && mobile.matches) sidebar.open = false;
  });

  return function render(user, section, vehicles) {
    const key = Object.hasOwn(sections, section) ? section : "dashboard";
    for (const [name, link] of links) {
      if (name === key) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }

    const [name, description, columns] = sections[key];
    const heading = document.createElement("h2");
    heading.id = "admin-section-title";
    heading.textContent = name;
    const intro = document.createElement("p");
    intro.className = "muted";
    intro.textContent = description;
    content.replaceChildren(heading, intro);

    if (!isAdministrator(user)) {
      const status = document.createElement("p");
      status.className = "view-notice";
      status.textContent = "Tu sesión no tiene acceso administrativo.";
      content.append(status);
      return;
    }

    const wrapper = document.createElement("div");
    wrapper.className = "table-responsive";
    const table = document.createElement("table");
    table.className = "table";
    const header = table.createTHead().insertRow();
    for (const column of columns) {
      const cell = document.createElement("th");
      cell.scope = "col";
      cell.textContent = column;
      header.append(cell);
    }
    const body = table.createTBody();
    if (key === "dashboard" && Array.isArray(vehicles)) {
      const row = body.insertRow();
      row.insertCell().textContent = "Unidades activas visibles";
      row.insertCell().textContent = String(vehicles.length);
    } else if (key === "unidades" && Array.isArray(vehicles)) {
      for (const unit of vehicles) {
        const row = body.insertRow();
        row.insertCell().textContent = unit.nombre || String(unit.id_vehiculo);
        row.insertCell().textContent = unit.modelo || "Sin modelo informado";
        row.insertCell().textContent = unit.id_empresa == null ? "Sin asignación informada" : `Empresa ${unit.id_empresa}`;
        row.insertCell().textContent = "Activa";
      }
    }
    const pending = body.insertRow().insertCell();
    pending.colSpan = columns.length;
    pending.textContent = key === "dashboard" && Array.isArray(vehicles) ? "Otros indicadores pendientes de integración autorizada."
      : key === "unidades" && Array.isArray(vehicles) ? "Administración de unidades pendiente de integración autorizada."
      : "Pendiente de integración autorizada.";
    wrapper.append(table);
    content.append(wrapper);
  };
}
