import { test, expect } from './fixtures.js';

const card = (es, fr) => `<div class="flashcard-container flashcard-phrase-container">
  <div class="flashcard-inner">
    <div class="flashcard-front">
      <div class="flashcard-phrase-es">${es}</div>
      <div class="flashcard-hint">Haz clic para voltear</div>
    </div>
    <div class="flashcard-back">
      <div class="flashcard-phrase"><span class="fr-click">${fr}</span></div>
    </div>
  </div>
</div>`;

const DECK = [card('La cuenta, por favor', "L'addition, s'il vous plaît"), card('Una mesa para dos', 'Une table pour deux')].join('\n');

const getTag = (html) => (html.match(/<div class="flashcard-tag">([^<]*)<\/div>/) || [])[1];
const promptOf = (call) => JSON.parse(call.body).contents.at(-1).parts[0].text;

test.describe('Etiquetas de Tarjetas de Frases', () => {
  test('la etiqueta escrita por el usuario aparece en cada tarjeta y se guarda', async ({ app, gemini, page }) => {
    await app.login('A');
    gemini.reply(DECK);
    await app.openModule('flashcards_frases');
    await page.fill('#input_frases', 'pedir la cuenta\nmesa para dos');
    await page.fill('#input_etiqueta', 'restaurante');
    await page.click('#submit-btn');
    await app.waitIdle();

    // Con etiqueta elegida no se pide sugerencia a la IA
    expect(promptOf(gemini.calls.at(-1))).not.toContain('phrase-tag-suggestion');
    await expect(app.output().locator('.flashcard-front .flashcard-tag')).toHaveText(['Restaurante', 'Restaurante']);
    await expect(app.output().locator('.flashcard-back .flashcard-tag')).toHaveCount(2);
    await expect(page.locator('#phrase-tag-edit')).toHaveValue('Restaurante');

    await app.clickButton('save-btn');
    const [lesson] = await app.lessons();
    expect(lesson.content).toContain('<div class="flashcard-tag">Restaurante</div>');
    await expect.poll(async () => (await app.serverDocs('users/A/saved_lessons')).length).toBe(1);
  });

  test('sin etiqueta la IA sugiere una (entre las ya usadas) y se puede cambiar', async ({ app, gemini, page }) => {
    await app.login('A');
    // Un mazo guardado antes con la etiqueta "Banco"
    gemini.reply(DECK);
    await app.openModule('flashcards_frases');
    await page.fill('#input_frases', 'abrir una cuenta');
    await page.fill('#input_etiqueta', 'Banco');
    await page.click('#submit-btn');
    await app.waitIdle();
    await app.clickButton('save-btn');

    // La sugerencia incluye las etiquetas que ya existen
    await app.openModule('flashcards_frases');
    await expect(page.locator('#input_etiqueta-datalist option').first()).toHaveAttribute('value', 'Banco');
    gemini.reply(`<div class="phrase-tag-suggestion">Restaurante</div>\n${DECK}`);
    await app.generate('flashcards_frases', 'input_frases', 'pedir la cuenta');
    const prompt = promptOf(gemini.calls.at(-1));
    expect(prompt).toContain('phrase-tag-suggestion');
    expect(prompt).toContain('Banco');

    await expect(app.output().locator('.phrase-tag-suggestion')).toHaveCount(0);
    await expect(app.output().locator('.flashcard-front .flashcard-tag').first()).toHaveText('Restaurante');

    // Guardar y luego crear una etiqueta nueva: se actualiza la lección guardada
    await app.clickButton('save-btn');
    await page.fill('#phrase-tag-edit', 'Cena con amigos');
    await page.locator('#phrase-tag-edit').press('Enter');
    await expect(app.output().locator('.flashcard-front .flashcard-tag').first()).toHaveText('Cena con amigos');
    await expect.poll(async () => (await app.lessons()).map(l => getTag(l.content)).sort()).toEqual(['Banco', 'Cena con amigos']);
    expect((await app.lessons()).some(l => l.content.includes('Restaurante'))).toBe(false);
    await expect.poll(async () => (await app.serverDocs('users/A/saved_lessons')).map(l => l.content.includes('Cena con amigos'))).toContain(true);

    // Filtro por etiqueta en Mis Lecciones Guardadas
    await app.openModule('saved_lessons');
    await page.locator('.saved-folder', { hasText: 'Tarjetas de Frases' }).click();
    await expect(page.locator('.saved-tag-chip')).toHaveText(['Todas (2)', 'Banco (1)', 'Cena con amigos (1)']);
    await expect(page.locator('.saved-card')).toHaveCount(2);
    await page.locator('.saved-tag-chip', { hasText: 'Banco' }).click();
    await expect(page.locator('.saved-card')).toHaveCount(1);
    await expect(page.locator('.saved-card .saved-lesson-tag')).toHaveText('Banco');
    await page.locator('.saved-tag-chip', { hasText: 'Todas' }).click();
    await expect(page.locator('.saved-card')).toHaveCount(2);
  });

  test('una etiqueta con HTML se muestra como texto', async ({ app, gemini, page }) => {
    gemini.reply(`<div class="phrase-tag-suggestion"><img src=x onerror=alert(1)>Trabajo</div>\n${DECK}`);
    await app.generate('flashcards_frases', 'input_frases', 'reunión');
    await expect(app.output().locator('.flashcard-tag img')).toHaveCount(0);
    await expect(app.output().locator('.flashcard-front .flashcard-tag').first()).toHaveText('Trabajo');
  });
});
