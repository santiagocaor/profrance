import { defineConfig } from 'vite';
import { cpSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();

// Dominio de autenticación de Firebase (authDomain en js/firebase.js): sirve el iframe del inicio de sesión
const FIREBASE_AUTH_DOMAIN = 'https://profrance-497a2.firebaseapp.com';

// Content Security Policy: qué orígenes puede usar la página. Limita el daño si algún día se cuela
// HTML malicioso (no podría cargar scripts ni enviar datos a otros dominios).
// GitHub Pages no permite cabeceras HTTP propias, así que va como <meta>, que no admite frame-ancestors.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // apis.google.com: script que Firebase Auth carga para el inicio de sesión con ventana emergente
  "script-src 'self' https://apis.google.com",
  // 'unsafe-inline' en estilos: la app usa muchos atributos style="…"
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  // googleusercontent.com: foto de perfil de la cuenta de Google
  "img-src 'self' data: https://*.googleusercontent.com",
  [
    "connect-src 'self'",
    'https://generativelanguage.googleapis.com', // Gemini
    'https://firestore.googleapis.com',          // Firestore
    'https://identitytoolkit.googleapis.com',    // Firebase Auth
    'https://securetoken.googleapis.com',        // renovación de la sesión
    'https://www.googleapis.com'
  ].join(' '),
  `frame-src ${FIREBASE_AUTH_DOMAIN} https://accounts.google.com https://apis.google.com`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

function contentSecurityPolicy() {
  return {
    name: 'content-security-policy',
    // Solo en la compilación: en `vite dev` bloquearía la recarga en vivo (websocket de Vite)
    apply: 'build',
    transformIndexHtml(html) {
      // Justo después de <meta charset>: el charset debe quedar en los primeros 1024 bytes
      // y la política tiene que llegar antes que cualquier recurso de la página
      const charset = /<meta charset="UTF-8">/i;
      if (!charset.test(html)) throw new Error('index.html debe declarar <meta charset="UTF-8">');
      const meta = `<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">`;
      return html.replace(charset, (m) => `${m}\n  ${meta}`);
    }
  };
}

// Copia a la salida los archivos que la app pide en tiempo de ejecución (no pasan por el bundle)
function copyStaticAssets() {
  let outDir;
  return {
    name: 'copy-static-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const dataDir = resolve(root, 'data');
      if (existsSync(dataDir)) {
        cpSync(dataDir, resolve(outDir, 'data'), { recursive: true });
      }

      // Iconos pequeños recortados de logo.png (el original, de 1,4 MB, no se publica)
      for (const icon of ['favicon-32.png', 'icon-192.png']) {
        const iconFile = resolve(root, icon);
        if (existsSync(iconFile)) {
          cpSync(iconFile, resolve(outDir, icon));
        }
      }
    }
  };
}

// En modo test (tests e2e) Firebase se sustituye por simulados en memoria: sin red ni credenciales
const testAliases = [
  { find: /^firebase\/app$/, replacement: resolve(root, 'tests/e2e/fakes/firebase/app.js') },
  { find: /^firebase\/auth$/, replacement: resolve(root, 'tests/e2e/fakes/firebase/auth.js') },
  { find: /^firebase\/firestore$/, replacement: resolve(root, 'tests/e2e/fakes/firebase/firestore.js') }
];

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [contentSecurityPolicy(), copyStaticAssets()],
  resolve: mode === 'test' ? { alias: testAliases } : {},
  build: {
    // El archivo de Firebase (Auth + Firestore) ronda los 810 kB sin comprimir (~210 kB con gzip)
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // Firebase en su propio archivo: cambia mucho menos que la app y el navegador lo reutiliza de caché
        manualChunks(id) {
          if (id.includes('node_modules/firebase/') || id.includes('node_modules/@firebase/')) return 'firebase';
        }
      }
    },
    ...(mode === 'test' ? { outDir: 'dist-test', minify: false, sourcemap: true } : {})
  }
}));
