const selectionKey = user => `vehiculo-iot-selection:${user.id_usuario}`;

export function rememberVehicle(user, id) {
  if (user?.id_usuario == null) return;
  if (id == null) sessionStorage.removeItem(selectionKey(user));
  else sessionStorage.setItem(selectionKey(user), String(id));
}

export function preferredVehicle(user, vehicles) {
  const saved = sessionStorage.getItem(selectionKey(user));
  return vehicles.find(vehicle => String(vehicle.id_vehiculo) === saved)?.id_vehiculo
    ?? (vehicles.length === 1 ? vehicles[0].id_vehiculo : null);
}

export function checkedVehicles(value) {
  if (!Array.isArray(value)) throw new Error("La API no devolvió una lista de vehículos.");
  return [...new Map(value.filter(vehicle => (
    Number.isSafeInteger(vehicle?.id_vehiculo) && vehicle.id_vehiculo > 0 && Number(vehicle.activo) === 1
  )).map(vehicle => [vehicle.id_vehiculo, vehicle])).values()];
}

export function rememberMovement(movements, event, seen) {
  if (event?.tipo_evento !== "movimiento_individual" || event.estado !== "ejecutado"
      || typeof event.id_orden !== "string" || !event.id_orden || typeof event.comando !== "string"
      || seen?.has(event.id_orden) || movements.some(row => row.id_orden === event.id_orden)) return movements;

  if (seen) {
    if (seen.size >= 256) seen.delete(seen.values().next().value);
    seen.add(event.id_orden);
  }
  return [event, ...movements]
    .sort((left, right) => (Date.parse(right.timestamp) || 0) - (Date.parse(left.timestamp) || 0))
    .slice(0, 10);
}

export function hasPermission(user, permission, companyId) {
  return (user?.permisos_globales ?? []).includes(permission)
    || (companyId != null && (user?.permisos_por_empresa?.[String(companyId)] ?? []).includes(permission));
}

export function isAdministrator(user) {
  return (user?.roles ?? []).some(role => ["SUPERADMIN", "ADMIN_EMPRESA", "ADMINISTRADOR"].includes(role));
}
