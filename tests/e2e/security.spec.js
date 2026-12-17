import { test, expect } from './fixtures.js';

// HTML malicioso que podría devolver el modelo (p. ej. por un texto pegado con instrucciones ocultas)
const MALICIOUS = 'Hola <img src="x:y" onerror="window.__pwned=(window.__pwned||0)+1"> '
  + '<span class="fr-click">bonjour <img src="x:z" onerror="window.__pwned=(window.__pwned||0)+1"></span>';

const pwnedCount = (page) => page.evaluate(() => window.__pwned || 0);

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

  test('el texto en francés sigue siendo interactivo', async ({ app, gemini }) => {
    gemini.reply('### Traducción\n<span class="fr-click">Bonjour tout le monde</span>');
    await app.generate('traductor', 'input_texto', 'hola');

    await expect(app.output().locator('.fr-word')).toHaveCount(4);
    await expect(app.output().locator('.fr-sentence-play')).toHaveCount(1);
  });
});
