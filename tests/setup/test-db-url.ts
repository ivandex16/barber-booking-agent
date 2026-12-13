// URL de la base de pruebas. En CI se puede cambiar con la variable TEST_DATABASE_URL.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://barberia:barberia@localhost:5432/barberia_test';
