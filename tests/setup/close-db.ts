// Al terminar cada archivo de pruebas cerramos las conexiones; si no, Jest no termina.
import { closeDb } from '../../src/api/db';

afterAll(() => closeDb());
