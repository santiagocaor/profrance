// Fixture común: sirve la app COMPILADA en modo test (dist-test/, ver global-setup.js) en un origen
// ficticio, de modo que los tests no necesitan red ni credenciales:
//  - Firebase                -> simulados de tests/e2e/fakes/firebase (alias de Vite en modo test)
//  - marked / DOMPurify      -> incluidos en la compilación, como en producción
//  - Content-Security-Policy -> la misma que en producción; una violación hace fallar el test
//  - Gemini                  -> simulado controlable con el fixture `gemini`
//  - Fuentes y demás         -> bloqueadas
import { test as base, expect } from '@playwright/test';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const DIST_DIR = resolve(here, '../../dist-test');

export const APP_ORIGIN = 'http://app.test';
export const API_KEY = 'test-api-key';

const CONTENT_TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.md': 'text/plain', '.png': 'image/png', '.json': 'application/json', '.map': 'application/json'
};

/**
 * Simulado de la API de Gemini.
 * - reply(text, { finishReason }): respuestas correctas con ese texto (y ese motivo de finalización)
 * - fail(status, message): responde siempre con ese error HTTP
 * - failOnce(status, message?): un error (HTML, o JSON si hay mensaje) y después respuestas correctas
 * - hang(): nunca responde (para probar el tiempo máximo)
 * - delayMs: retraso antes de responder
 * - calls: peticiones recibidas { method, url, headers, body }
 * - models: lo que devuelve GET /v1beta/models
 * - retired: modelos que responden 404 (retirados); los demás responden según el modo
 */
function createGeminiMock() {
  const mock = {
    calls: [],
    delayMs: 0,
    models: [],
    retired: [],
    _text: '',
    _finishReason: undefined,
    _mode: { type: 'ok' },
    reply(text, { finishReason } = {}) { this._text = text; this._finishReason = finishReason; this._mode = { type: 'ok' }; },
    fail(status, message = `HTTP ${status}`) { this._mode = { type: 'fail', status, message }; },
    failOnce(status, message) { this._mode = { type: 'failOnce', status, message }; },
    hang() { this._mode = { type: 'hang' }; },
    async handle(route) {
      const req = route.request();
      this.calls.push({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
      const text = this._text;
      const finishReason = this._finishReason;
      if (this.delayMs) await new Promise(r => setTimeout(r, this.delayMs));

      if (req.method() === 'GET') {
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ models: this.models }) });
      }
      const mode = this._mode;
      const model = /\/models\/([^/:]+):generateContent/.exec(req.url())?.[1];
      if (this.retired.includes(model)) {
        return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { message: `models/${model} is not found for API version v1beta` } }) });
      }
      if (mode.type === 'hang') return;
      if (mode.type === 'fail') {
        return route.fulfill({ status: mode.status, contentType: 'application/json', body: JSON.stringify({ error: { message: mode.message } }) });
      }
      if (mode.type === 'failOnce') {
        this._mode = { type: 'ok' };
        if (mode.message) {
          return route.fulfill({ status: mode.status, contentType: 'application/json', body: JSON.stringify({ error: { message: mode.message } }) });
        }
        return route.fulfill({ status: mode.status, contentType: 'text/html', body: '<html>error</html>' });
      }
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, ...(finishReason && { finishReason }) }] })
      });
    }
  };
  return mock;
}

async function routeExternalServices(page, gemini) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());

    if (url.origin === APP_ORIGIN) {
      const file = resolve(DIST_DIR, '.' + decodeURIComponent(url.pathname));
      if (!file.startsWith(DIST_DIR + sep) || !existsSync(file) || !statSync(file).isFile()) {
        return route.fulfill({ status: 404, body: '' });
      }
      return route.fulfill({ body: readFileSync(file), contentType: CONTENT_TYPES[extname(file)] || 'application/octet-stream' });
    }
    if (url.host === 'generativelanguage.googleapis.com') {
      return gemini.handle(route);
    }
    return route.abort();
  });
}

/** Acciones y consultas habituales sobre la app */
class AppDriver {
  constructor(page) {
    this.page = page;
    this.allowedCspViolations = [];
  }

  /**
   * Declara violaciones de CSP esperadas en este test (p. ej. al probar HTML malicioso, Chrome informa
   * de los atributos onerror que la CSP prohíbe aunque se analicen en un documento inerte y no se ejecuten).
   */
  expectCspViolations(pattern) {
    this.allowedCspViolations.push(pattern);
  }

  /** Abre un módulo desde el menú; si es una variante de un grupo (Diálogo, Frases…), la elige dentro */
  async openModule(id) {
    await this.page.click(`.nav-item[data-variants~="${id}"]`);
    const variant = this.page.locator(`.variant-btn[data-id="${id}"]`);
    if (await variant.count() && !(await variant.getAttribute('class')).includes('active')) await variant.click();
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
    // Registrar cualquier recurso o petición que bloquee la Content-Security-Policy
    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__cspViolations.push(`${e.violatedDirective} → ${e.blockedURI || '(inline)'} @ ${e.sourceFile}:${e.lineNumber} [${e.sample}]`);
      });
    });

    await routeExternalServices(page, gemini);
    await page.goto(`${APP_ORIGIN}/index.html`);
    await page.fill('#api-key', API_KEY);

    // La CSP de producción debe estar presente en la compilación que se prueba
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);

    const driver = new AppDriver(page);
    await use(driver);

    expect(pageErrors, 'la página no debe lanzar errores no capturados').toEqual([]);
    const cspViolations = (await page.evaluate(() => window.__cspViolations).catch(() => []))
      .filter(v => !driver.allowedCspViolations.some(pattern => pattern.test(v)));
    expect(cspViolations, 'la Content-Security-Policy no debe bloquear nada de la app').toEqual([]);
  }
});

export { expect };
