// Compila la app en modo test antes de los tests e2e: el mismo build que producción (bundle, CSP),
// pero con Firebase sustituido por los simulados de tests/e2e/fakes (ver vite.config.js).
import { build } from 'vite';

export default async function globalSetup() {
  await build({ mode: 'test', logLevel: 'warn' });
}
