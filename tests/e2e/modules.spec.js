import { test, expect } from './fixtures.js';

const LECTURA_RESPONSE = '### Texto en Francés\n<span class="fr-click">Bonjour.</span>\n\n### Traducción al Español\nHola.';

/** Texto del prompt enviado a Gemini en la petición n */
const promptOf = (gemini, n = 0) => JSON.parse(gemini.calls[n].body).contents[0].parts[0].text;

test.describe('Opciones de cada módulo', () => {
  test('Lectura incluye la guía del nivel MCER y usa la vista bilingüe', async ({ app, gemini, page }) => {
    gemini.reply(LECTURA_RESPONSE);
    await app.openModule('lectura');
    await page.selectOption('#input_nivel', 'B1');
    await page.fill('#input_tema', 'Montréal');
    await page.click('#submit-btn');
    await app.waitIdle();

    expect(promptOf(gemini)).toContain('Niveau B1 — Cadre de référence');
    await expect(app.output().locator('.lectura-paragraph-group')).toHaveCount(1);
  });

  test('el Analizador usa la vista bilingüe pero no la guía de nivel', async ({ app, gemini }) => {
    gemini.reply(LECTURA_RESPONSE);
    await app.generate('analizador', 'input_texto', 'Bonjour.');

    expect(promptOf(gemini)).not.toContain('Cadre de référence');
    await expect(app.output().locator('.lectura-paragraph-group')).toHaveCount(1);
  });

  test('el panel de entrada se contrae tras una respuesta, salvo en los módulos que lo fijan', async ({ app, gemini, page }) => {
    gemini.reply('### Traducción\nBonjour');
    await app.generate('traductor', 'input_texto', 'hola');
    await expect(page.locator('#input-panel')).toHaveClass(/collapsed/);

    gemini.reply('Salut!');
    await app.generate('chat', 'input_tema', 'café');
    await expect(page.locator('#input-panel')).not.toHaveClass(/collapsed/);
  });
});
