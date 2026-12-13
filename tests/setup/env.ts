// Corre antes de cada archivo de pruebas, ANTES de importar el código:
// así el Pool de src/api/db.ts se conecta a barberia_test y nunca a la base de desarrollo.
import { TEST_DATABASE_URL } from './test-db-url';

process.env.DATABASE_URL = TEST_DATABASE_URL;
