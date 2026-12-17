import { readFile } from 'node:fs/promises';
import { test, expect } from './fixtures.js';

test.describe('Lección exportada como HTML', () => {
  test('el archivo descargado funciona solo: las palabras y frases se pronuncian', async ({ app, gemini, page, context }) => {
    gemini.reply('### Traducción\n<span class="fr-click">Bonjour tout le monde</span>');
    await app.generate('traductor', 'input_texto', 'hola');

    const [download] = await Promise.all([page.waitForEvent('download'), app.clickButton('export-html-btn')]);
    const html = await readFile(await download.path(), 'utf8');

    const exported = await context.newPage();
    const errors = [];
    exported.on('pageerror', (err) => errors.push(err.message));
    await exported.setContent(html);
    await exported.evaluate(() => {
      window.__spoken = [];
      window.speechSynthesis.getVoices = () => [{ lang: 'en-US', name: 'test' }];
      window.speechSynthesis.speak = (u) => window.__spoken.push(u.text);
    });

    await exported.locator('.fr-word', { hasText: 'Bonjour' }).click();
    await exported.locator('.fr-sentence-play').click();
    await expect.poll(() => exported.evaluate(() => window.__spoken)).toEqual(['Bonjour', 'Bonjour tout le monde']);
    expect(errors).toEqual([]);
  });
});
