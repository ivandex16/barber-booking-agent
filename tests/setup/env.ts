// Corre antes de cada archivo de pruebas, ANTES de importar el código:
// así el Pool de src/api/db.ts se conecta a barberia_test y nunca a la base de desarrollo.
// La API entra como api_user (SEC-04), igual que en producción: si le falta un permiso, falla una prueba.
import { API_DATABASE_URL, TEST_DATABASE_URL } from './test-db-url';

process.env.DATABASE_URL = API_DATABASE_URL;
// Solo para resetDb (vaciar tablas no está permitido a api_user).
process.env.ADMIN_DATABASE_URL = TEST_DATABASE_URL;
