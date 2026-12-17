// Fixture común: sirve la app desde el repositorio en un origen ficticio y sustituye todos los
// servicios externos, de modo que los tests no necesitan red ni credenciales:
//  - Firebase (gstatic)     -> simulados de tests/e2e/fakes/firebase
//  - marked / DOMPurify      -> copias de node_modules (mismas versiones que el CDN)
//  - Gemini                  -> simulado controlable con el fixture `gemini`
//  - Fuentes y demás         -> bloqueadas
import { test as base, expect } from '@playwright/test';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
const require = createRequire(import.meta.url);

export const APP_ORIGIN = 'http://app.test';
export const API_KEY = 'test-api-key';

const CONTENT_TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.md': 'text/plain', '.png': 'image/png', '.json': 'application/json'
};

const CDN_FILES = {
  marked: require.resolve('marked/marked.min.js'),
  dompurify: require.resolve('dompurify/dist/purify.min.js')
};

/**
 * Simulado de la API de Gemini.
 * - reply(text): respuestas correctas con ese texto
 * - fail(status, message): responde siempre con ese error HTTP
 * - failOnce(status): un error y después respuestas correctas
 * - hang(): nunca responde (para probar el tiempo máximo)
 * - delayMs: retraso antes de responder
 * - calls: peticiones recibidas { method, url, headers, body }
 * - models: lo que devuelve GET /v1beta/models
 */
function createGeminiMock() {
  const mock = {
    calls: [],
    delayMs: 0,
    models: [],
    _text: '',
    _mode: { type: 'ok' },
    reply(text) { this._text = text; this._mode = { type: 'ok' }; },
    fail(status, message = `HTTP ${status}`) { this._mode = { type: 'fail', status, message }; },
    failOnce(status) { this._mode = { type: 'failOnce', status }; },
    hang() { this._mode = { type: 'hang' }; },
    async handle(route) {
      const req = route.request();
      this.calls.push({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
      const text = this._text;
      if (this.delayMs) await new Promise(r => setTimeout(r, this.delayMs));

      if (req.method() === 'GET') {
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ models: this.models }) });
      }
      const mode = this._mode;
      if (mode.type === 'hang') return;
      if (mode.type === 'fail') {
        return route.fulfill({ status: mode.status, contentType: 'application/json', body: JSON.stringify({ error: { message: mode.message } }) });
      }
      if (mode.type === 'failOnce') {
        this._mode = { type: 'ok' };
        return route.fulfill({ status: mode.status, contentType: 'text/html', body: '<html>error</html>' });
      }
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })
      });
    }
  };
  return mock;
}

async function routeExternalServices(page, gemini) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());

    if (url.origin === APP_ORIGIN) {
      const file = resolve(repoRoot, '.' + decodeURIComponent(url.pathname));
      if (!file.startsWith(repoRoot) || !existsSync(file) || !statSync(file).isFile()) {
        return route.fulfill({ status: 404, body: '' });
      }
      return route.fulfill({ body: readFileSync(file), contentType: CONTENT_TYPES[extname(file)] || 'application/octet-stream' });
    }
    if (url.host === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
      const name = url.pathname.match(/firebase-(app|auth|firestore)\.js$/)?.[1];
      if (!name) return route.abort();
      return route.fulfill({ body: readFileSync(join(here, 'fakes/firebase', `${name}.js`)), contentType: 'text/javascript' });
    }
    if (url.host === 'cdn.jsdelivr.net') {
      const file = url.pathname.includes('/marked@') ? CDN_FILES.marked
        : url.pathname.includes('/dompurify@') ? CDN_FILES.dompurify : null;
      if (!file) return route.abort();
      return route.fulfill({ body: readFileSync(file), contentType: 'text/javascript' });
    }
    if (url.host === 'generativelanguage.googleapis.com') {
      return gemini.handle(route);
    }
    return route.abort();
  });
}

/** Acciones y consultas habituales sobre la app */
class AppDriver {
  constructor(page) { this.page = page; }

  async openModule(id) {
    await this.page.click(`.nav-item[data-id="${id}"]`);
  }

  /** Abre el módulo, rellena el campo y envía el formulario (sin esperar la respuesta) */
  async submit(moduleId, inputId, value) {
    await this.openModule(moduleId);
    await this.page.fill(`#${inputId}`, value);
    await this.page.click('#submit-btn');
  }

  async waitIdle() {
    await expect(this.page.locator('#loading')).toBeHidden();
  }

  /** Envía y espera a que termine la petición */
  async generate(moduleId, inputId, value) {
    await this.submit(moduleId, inputId, value);
    await this.waitIdle();
  }

  output() { return this.page.locator('#output-content'); }

  /** Clic directo: sin la fuente de iconos, sus nombres se ven como texto y se solapan */
  async clickButton(id) {
    await this.page.evaluate((id) => document.getElementById(id).click(), id);
  }

  lessons() {
    return this.page.evaluate(() => JSON.parse(localStorage.getItem('savedLessons') || '[]'));
  }

  dictionary() {
    return this.page.evaluate(() => JSON.parse(localStorage.getItem('savedDictionaryWords') || '[]'));
  }

  /** Documentos confirmados en el "servidor" simulado, p. ej. serverDocs('users/A/saved_lessons') */
  serverDocs(path) {
    return this.page.evaluate((p) => Object.values(window.__fb.server[p] || {}), path);
  }

  async login(uid) {
    await this.page.evaluate((uid) => window.__fb.setUser({ uid, displayName: uid }), uid);
  }

  async logout() {
    await this.page.evaluate(() => window.__fb.setUser(null));
  }
}

export const test = base.extend({
  // Activar con test.use({ fakeClock: true }) para controlar el tiempo con page.clock
  fakeClock: [false, { option: true }],

  gemini: async ({}, use) => {
    await use(createGeminiMock());
  },

  app: async ({ page, gemini, fakeClock }, use) => {
    if (fakeClock) await page.clock.install();
    page.on('dialog', (dialog) => dialog.accept());
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error));

    await routeExternalServices(page, gemini);
    await page.goto(`${APP_ORIGIN}/index.html`);
    await page.fill('#api-key', API_KEY);

    await use(new AppDriver(page));

    expect(pageErrors, 'la página no debe lanzar errores no capturados').toEqual([]);
  }
});

export { expect };
