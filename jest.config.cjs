// Configuración de Jest. Es .cjs porque package.json tiene "type": "module".
// ts-jest compila los .ts a CommonJS solo para las pruebas; el código de la app no cambia.
/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: {
          module: 'commonjs',
          moduleResolution: 'node10',
          types: ['node', 'jest'],
        },
      },
    ],
  },
  // Las pruebas usan un Postgres real (base barberia_test). Ver tests/setup/.
  globalSetup: '<rootDir>/tests/setup/global-setup.ts',
  setupFiles: ['<rootDir>/tests/setup/env.ts'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup/close-db.ts'],
  // Todos los archivos comparten la misma base: corren uno tras otro, no en paralelo.
  maxWorkers: 1,
  // Ninguna prueba puede tardar mucho: no hay Gemini real, y Postgres corre en local.
  testTimeout: 5000,
};
