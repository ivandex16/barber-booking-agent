// URL de la base de pruebas. En CI se puede cambiar con la variable TEST_DATABASE_URL.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://barberia:barberia@localhost:5432/barberia_test';

/** La misma base, entrando como la API en producción (db/18-api-user.sql). Contraseña solo de pruebas. */
export const API_USER_PASSWORD = 'api-solo-pruebas';
export const API_DATABASE_URL = (() => {
  const url = new URL(TEST_DATABASE_URL);
  url.username = 'api_user';
  url.password = API_USER_PASSWORD;
  return url.toString();
})();
