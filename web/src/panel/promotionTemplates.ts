export const templates = {
  visits: { label: "Sellos", hint: "Con 6 sellos, la siguiente visita sale al 50 %" },
  birthday: { label: "Cumpleaños", hint: "20 % en la semana de su cumpleaños" },
  first_visit: { label: "Primera visita", hint: "Bienvenida a clientes nuevos" },
  win_back: { label: "Te extrañamos", hint: "Si lleva 45 o más días sin venir" },
  slow_hours: { label: "Horas flojas", hint: "Lunes a jueves, de 2:00 a 5:00 p. m." },
  blank: { label: "En blanco", hint: "Crear una regla desde cero" },
};
export type Template = keyof typeof templates;
