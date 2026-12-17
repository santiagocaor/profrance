import { test, expect } from './fixtures.js';

const DICT_JSON = JSON.stringify({ entrada_original: 'maison', palabra_raiz: 'maison', traducciones: [{ significado: 'casa' }] });

test.describe('Peticiones en curso', () => {
  test('una respuesta que llega después de cambiar de módulo se descarta', async ({ app, gemini, page }) => {
    gemini.delayMs = 800;
    gemini.reply(DICT_JSON);
    await app.submit('diccionario', 'input_palabra', 'maison');
    await page.waitForTimeout(100);
    await app.openModule('traductor');

    await expect(page.locator('#loading')).toBeHidden();
    await page.waitForTimeout(1000); // la respuesta ya llegó
    await expect(app.output().locator('.placeholder-text')).toHaveCount(1);
    await expect(page.locator('.dict-history-container')).toHaveCount(0);
    await expect(page.locator('#save-btn')).toBeHidden();
    await expect(page.locator('#submit-btn')).toBeEnabled();
    expect(await app.dictionary()).toEqual([]);
  });

  test('Ctrl+Enter repetido no lanza peticiones duplicadas', async ({ app, gemini, page }) => {
    gemini.delayMs = 500;
    gemini.reply('### Traducción\nBonjour');
    await app.openModule('traductor');
    await page.fill('#input_texto', 'hola');
    for (let i = 0; i < 3; i++) await page.keyboard.press('Control+Enter');

    await app.waitIdle();
    await expect(app.output()).toContainText('Bonjour');
    expect(gemini.calls).toHaveLength(1);
  });

  test('el Diccionario funciona tras descartar una respuesta tardía', async ({ app, gemini, page }) => {
    gemini.delayMs = 500;
    gemini.reply(DICT_JSON);
    await app.submit('diccionario', 'input_palabra', 'maison');
    await app.openModule('traductor');

    gemini.delayMs = 0;
    await app.generate('diccionario', 'input_palabra', 'maison');
    await expect(app.output()).toContainText('casa');
    await expect(page.locator('.dict-chip')).toHaveCount(1);
  });

  test('el chat saluda y responde', async ({ app, gemini, page }) => {
    gemini.reply('Salut! Ça va?');
    await app.generate('chat', 'input_tema', 'café');
    gemini.reply('Très bien!');
    await page.fill('#chat-user-input', 'Oui');
    await page.press('#chat-user-input', 'Enter');

    await expect(page.locator('.chat-bubble.ai')).toHaveCount(2);
    await expect(page.locator('.chat-bubble.user')).toHaveText('Oui');
  });
});
