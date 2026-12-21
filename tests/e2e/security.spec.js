import { test, expect } from './fixtures.js';

// HTML malicioso que podría devolver el modelo (p. ej. por un texto pegado con instrucciones ocultas)
const MALICIOUS = 'Hola <img src="x:y" onerror="window.__pwned=(window.__pwned||0)+1"> '
  + '<span class="fr-click">bonjour <img src="x:z" onerror="window.__pwned=(window.__pwned||0)+1"></span>';

const pwnedCount = (page) => page.evaluate(() => window.__pwned || 0);

// La CSP prohíbe los atributos on*: Chrome lo notifica al analizar el HTML malicioso (DOMPurify y el
// documento inerte), sin ejecutarlo. Es la segunda barrera funcionando, no un fallo.
test.beforeEach(async ({ app }) => {
  app.expectCspViolations(/^script-src-attr /);
});

test.describe('XSS en la salida del modelo', () => {
  test('el Traductor no ejecuta manejadores del HTML del modelo', async ({ app, gemini, page }) => {
    gemini.reply(`### Traducción\n${MALICIOUS}`);
    await app.generate('traductor', 'input_texto', 'hola');

    await expect(app.output()).toContainText('bonjour');
    await page.waitForTimeout(200); // margen para que un onerror llegara a dispararse
    expect(await pwnedCount(page)).toBe(0);
  });

  test('el Analizador (layout de lectura) no ejecuta manejadores', async ({ app, gemini, page }) => {
    gemini.reply(`### Texto en Francés\n${MALICIOUS}\n\n### Traducción al Español\nHola\n\n### Glosario\n${MALICIOUS}`);
    await app.generate('analizador', 'input_texto', 'texte');

    await expect(app.output().locator('.lectura-paragraph-group')).not.toHaveCount(0);
    await page.waitForTimeout(200);
    expect(await pwnedCount(page)).toBe(0);
  });

  test('la CSP de producción no permite scripts en línea ni de otros dominios', async ({ page }) => {
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    const scriptSrc = csp.split(';').map(d => d.trim()).find(d => d.startsWith('script-src '));
    expect(scriptSrc).toBe("script-src 'self' https://apis.google.com");
    expect(csp).toContain("object-src 'none'");
  });

  test('el texto en francés sigue siendo interactivo', async ({ app, gemini }) => {
    gemini.reply('### Traducción\n<span class="fr-click">Bonjour tout le monde</span>');
    await app.generate('traductor', 'input_texto', 'hola');

    await expect(app.output().locator('.fr-word')).toHaveCount(4);
    await expect(app.output().locator('.fr-sentence-play')).toHaveCount(1);
  });

  test('los textos con comillas no añaden atributos a los chips del historial', async ({ app, gemini, page }) => {
    const evil = 'x" onfocus="window.__pwned=1" autofocus data-evil="1';
    gemini.reply(JSON.stringify({ entrada_original: evil, palabra_raiz: evil, traducciones: [{ significado: 'casa' }] }));
    await app.generate('diccionario', 'input_palabra', 'x');

    const openBtn = page.locator('.dict-chip-open').first();
    await expect(openBtn).toHaveAttribute('title', `Ver detalles de: ${evil}`);
    await expect(openBtn).toContainText(evil);
    await expect(page.locator('.dict-chip-delete').first()).toHaveAttribute('aria-label', `Eliminar ${evil} del historial`);
    await expect(page.locator('[data-evil], [onfocus], [autofocus]')).toHaveCount(0);
    expect(await pwnedCount(page)).toBe(0);
  });
});
