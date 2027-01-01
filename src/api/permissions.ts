// Catálogo compartido con la web. Las claves inactivas se guardan desde R7.1.
export const PERMISSIONS = [
  { key: "appointments.create", label: "Crear citas", initial: true, active: true },
  { key: "appointments.charge", label: "Cobrar", initial: true, active: true },
  { key: "appointments.cancel", label: "Cancelar citas", initial: true, active: true },
  { key: "appointments.no_show", label: "Marcar «No vino»", initial: true, active: true },
  { key: "clients.view_phone", label: "Ver el celular del cliente", initial: true, active: true },
  { key: "clients.manage", label: "Ver y editar fichas de clientes", initial: true, active: true },
  { key: "discounts.manual", label: "Descuento puntual", initial: true, active: true },
  { key: "charges.void", label: "Anular un cobro", initial: false, active: true },
  { key: "barbers.day_off", label: "Marcar que un barbero faltó hoy", initial: true, active: true },
  { key: "promotions.results", label: "Ver resultados de promociones", initial: false, active: true },
  { key: "promotions.manage", label: "Crear, editar y pausar promociones", initial: false, active: true },
  { key: "services.manage", label: "Editar servicios y precios", initial: false, active: true },
  { key: "barbers.manage", label: "Editar barberos y horarios fijos", initial: false, active: true },
  { key: "ratings.view", label: "Ver calificaciones", initial: false, active: true },
  { key: "profile.manage", label: "Editar perfil e imágenes", initial: false, active: true },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["key"];
export const ALL_PERMISSIONS = PERMISSIONS.map((p) => p.key);
export const STAFF_PERMISSIONS = PERMISSIONS.filter((p) => p.initial).map((p) => p.key);
export const STAFF_CAP = 20;

export const ROLES = {
  owner: { label: "Dueño", description: "Administra la barbería y el equipo", invite: false, editable: false, needsBarber: false },
  staff: { label: "Administrador", description: "Atiende la caja y la agenda", invite: true, editable: true, needsBarber: false },
  barber: { label: "Barbero", description: "Ve sus citas y avisa si alguien no vino", invite: true, editable: false, needsBarber: true },
} as const;

export type Role = keyof typeof ROLES;
export const ROLE_KEYS = Object.keys(ROLES) as Role[];
export const INVITABLE = ROLE_KEYS.filter((role) => ROLES[role].invite);
