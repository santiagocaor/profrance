import { readFile } from 'node:fs/promises';
import { test, expect } from './fixtures.js';

// Voces parecidas a las de Edge en Windows; headless no trae ninguna
const EDGE_VOICES = [
  { lang: 'fr-FR', name: 'Microsoft Hortense - French (France)' },
  { lang: 'fr-FR', name: 'Microsoft Denise Online (Natural) - French (France)' },
  { lang: 'fr-BE', name: 'Microsoft Charline Online (Natural) - French (Belgium)' },
  { lang: 'fr-CA', name: 'Microsoft Sylvie Online (Natural) - French (Canada)' },
  { lang: 'fr-CA', name: 'Microsoft Antoine Online (Natural) - French (Canada)' },
  { lang: 'en-US', name: 'Microsoft Aria Online (Natural) - English (United States)' },
];

/** Sustituye las voces del navegador y registra qué voz se usa en cada lectura */
function fakeVoices(voices) {
  window.__spoken = [];
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.speechSynthesis.getVoices = () => voices;
  window.speechSynthesis.speak = (u) => window.__spoken.push({ text: u.text, voice: u.voice && u.voice.name, lang: u.lang });
  window.speechSynthesis.dispatchEvent(new Event('voiceschanged'));
}

test.describe('Voz en francés (Ajustes)', () => {
  test('lista las voces francesas, Quebec primero, y usa la elegida en toda la app', async ({ app, gemini, page }) => {
    await page.evaluate(fakeVoices, EDGE_VOICES);
    const select = page.locator('#voice-select');

    // Automática = natural de Quebec; Aria (inglés) no aparece
    await expect(select.locator('option').first()).toHaveText('Automática: Sylvie');
    await expect(select.locator('optgroup').first()).toHaveAttribute('label', 'Quebec / Canadá');
    await expect(select.locator('option')).toHaveCount(6);
    await expect(select.locator('option', { hasText: 'Aria' })).toHaveCount(0);

    // Elegir una voz la hace sonar y se recuerda
    await select.selectOption('Microsoft Antoine Online (Natural) - French (Canada)');
    await expect.poll(() => page.evaluate(() => window.__spoken.at(-1).voice)).toBe('Microsoft Antoine Online (Natural) - French (Canada)');
    expect(await page.evaluate(() => localStorage.getItem('frenchVoice'))).toBe('Microsoft Antoine Online (Natural) - French (Canada)');

    // El botón de escuchar también la usa
    await page.locator('#voice-test-btn').click();
    await expect.poll(() => page.evaluate(() => window.__spoken.length)).toBe(2);

    // Y las frases de los resultados
    gemini.reply('### Traducción\n<span class="fr-click">Bonjour tout le monde</span>');
    await app.generate('traductor', 'input_texto', 'hola');
    await page.locator('.fr-sentence-play').first().click();
    await expect.poll(() => page.evaluate(() => window.__spoken.at(-1))).toMatchObject({ text: 'Bonjour tout le monde', voice: 'Microsoft Antoine Online (Natural) - French (Canada)' });

    // El HTML exportado lleva la misma voz
    const [download] = await Promise.all([page.waitForEvent('download'), app.clickButton('export-html-btn')]);
    const html = await readFile(await download.path(), 'utf8');
    expect(html).toContain('"Microsoft Antoine Online (Natural) - French (Canada)"');
  });

  test('si la voz guardada no existe en este navegador, elige otra sola', async ({ app, page }) => {
    await page.evaluate(() => localStorage.setItem('frenchVoice', 'Microsoft Antoine Online (Natural) - French (Canada)'));
    // Voces de Chrome/Brave: no hay Antoine
    await page.evaluate(fakeVoices, [
      { lang: 'fr-FR', name: 'Google français' },
      { lang: 'fr-CA', name: 'Microsoft Claude - French (Canada)' },
    ]);
    const select = page.locator('#voice-select');
    await expect(select).toHaveValue('');
    await expect(select.locator('option').first()).toHaveText('Automática: Google français');
    await page.locator('#voice-test-btn').click();
    await expect.poll(() => page.evaluate(() => window.__spoken.at(-1).voice)).toBe('Google français');
  });

  test('sin lista de voces (Edge en el móvil): avisa y lee igual en francés al momento', async ({ app, page }) => {
    await page.evaluate(fakeVoices, []);
    const select = page.locator('#voice-select');
    await expect(select.locator('option')).toHaveText(['Voz francesa del sistema']);
    await expect(page.locator('#voice-hint')).toContainText('no deja elegir voz');
    await page.locator('#voice-test-btn').click();
    // Suena sin esperar un «voiceschanged» que en el móvil nunca llega
    await expect.poll(() => page.evaluate(() => window.__spoken.length)).toBe(1);
    expect(await page.evaluate(() => window.__spoken[0].lang)).toBe('fr-CA');
  });

  test('entiende idiomas como «fr_CA» y avisa si solo hay voces básicas', async ({ app, page }) => {
    await page.evaluate(fakeVoices, [
      { lang: 'fr_FR', name: 'Voz A' },
      { lang: 'fr_CA', name: 'Voz B' },
    ]);
    const select = page.locator('#voice-select');
    await expect(select.locator('option').first()).toHaveText('Automática: Voz B');
    await expect(select.locator('optgroup').first()).toHaveAttribute('label', 'Quebec / Canadá');
    await expect(page.locator('#voice-hint')).toContainText('Solo hay voces básicas');
  });
});
