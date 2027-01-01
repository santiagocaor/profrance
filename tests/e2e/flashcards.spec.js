import { test, expect } from './fixtures.js';

const DICT_JSON = JSON.stringify({
  entrada_original: 'Inattendu',
  palabra_raiz: 'inattendu',
  fonetica_simplificada: 'i-na-tan-dú',
  traducciones: [
    { significado: 'inesperado', ejemplo_frances: 'Une visite inattendue.', ejemplo_espanol: 'Una visita inesperada.' },
    { significado: 'imprevisto', ejemplo_frances: 'Un résultat inattendu.', ejemplo_espanol: 'Un resultado imprevisto.' }
  ]
});

// Formato que pide el prompt del Traductor
const TRAD_DESDE_ESPANOL = '### Traducción\n<span class="fr-click">Je voudrais un café, s\'il vous plaît.</span>\n\n### Consejos del Profesor\n- **<span class="fr-click">Je voudrais</span>** es más cortés que *je veux*.';
const TRAD_DESDE_FRANCES = '### Traducción\n<span class="fr-click">Je suis très fatigué aujourd\'hui.</span>\n\nEstoy muy cansado hoy.\n\n### Consejos del Profesor\n- *Fatigué* concuerda con el sujeto.';

const cards = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('savedFlashcards') || '[]'));
const addCardBtn = (page) => page.locator('#add-card-btn');

test.describe('Mazo personal de tarjetas', () => {
  test('una palabra del Diccionario se añade a Tarjetas de Memoria y se repasa', async ({ app, gemini, page }) => {
    await app.login('A');
    gemini.reply(DICT_JSON);
    await app.generate('diccionario', 'input_palabra', 'Inattendu');

    await expect(addCardBtn(page)).toBeVisible();
    await app.clickButton('add-card-btn');
    await expect(addCardBtn(page)).toHaveClass(/active/);
    await expect(addCardBtn(page)).toHaveAttribute('title', 'Ya está en Mis palabras sueltas');

    const [card] = await cards(page);
    expect(card).toMatchObject({
      type: 'word', fr: 'inattendu', es: 'inesperado, imprevisto', pronunciation: 'i-na-tan-dú',
      examples: [{ fr: 'Une visite inattendue.', es: 'Una visita inesperada.' }, { fr: 'Un résultat inattendu.', es: 'Un resultado imprevisto.' }]
    });
    await expect.poll(async () => (await app.serverDocs('users/A/flashcards')).map(c => c.fr)).toEqual(['inattendu']);

    // Pulsarlo otra vez no la duplica
    await app.clickButton('add-card-btn');
    expect(await cards(page)).toHaveLength(1);

    // Repaso en Tarjetas de Memoria, sin consultar a la IA
    const callsBefore = gemini.calls.length;
    await app.openModule('flashcards');
    await expect(page.locator('.deck-section')).toContainText('Mis palabras sueltas (1)');
    await page.getByRole('button', { name: 'Repasar' }).click();
    const flashcard = app.output().locator('.flashcard-container');
    await expect(flashcard).toHaveCount(1);
    await expect(flashcard.locator('.flashcard-word')).toContainText('inattendu');
    await expect(flashcard.locator('.flashcard-translation')).toHaveText('inesperado, imprevisto');
    await flashcard.locator('.flashcard-hint').click();
    await expect(flashcard).toHaveClass(/flipped/);
    expect(gemini.calls.length).toBe(callsBefore);

    // Las palabras no aparecen en el mazo de frases
    await app.openModule('flashcards_frases');
    await expect(page.locator('.deck-section')).toContainText('Mis frases sueltas (0)');
  });

  test('una traducción del español se añade a Tarjetas de Frases con el texto escrito', async ({ app, gemini, page }) => {
    gemini.reply(TRAD_DESDE_ESPANOL);
    await app.generate('traductor', 'input_texto', 'Quisiera un café, por favor.');
    await app.clickButton('add-card-btn');

    expect(await cards(page)).toMatchObject([{ type: 'phrase', fr: "Je voudrais un café, s'il vous plaît.", es: 'Quisiera un café, por favor.' }]);

    await app.openModule('flashcards_frases');
    await page.getByRole('button', { name: 'Repasar' }).click();
    const flashcard = app.output().locator('.flashcard-phrase-container');
    await expect(flashcard.locator('.flashcard-phrase-es')).toHaveText('Quisiera un café, por favor.');
    await expect(flashcard.locator('.flashcard-phrase')).toContainText("Je voudrais un café, s'il vous plaît.");
  });

  test('las tarjetas del Traductor también aparecen en Mis Lecciones Guardadas', async ({ app, gemini, page }) => {
    gemini.reply(TRAD_DESDE_ESPANOL);
    await app.generate('traductor', 'input_texto', 'Quisiera un café, por favor.');
    await app.clickButton('add-card-btn');

    await app.openModule('saved_lessons');
    const folder = page.locator('.saved-folder', { hasText: 'Mis frases sueltas' });
    await expect(folder).toContainText('1 tarjeta');
    await folder.click();
    await page.getByRole('button', { name: 'Repasar' }).click();
    await expect(app.output().locator('.flashcard-phrase-es')).toHaveText('Quisiera un café, por favor.');

    // Al repasar, la lista se pliega como con una lección; se vuelve a ella para quitar la tarjeta
    await page.locator('.input-panel-back').click();
    await page.getByRole('button', { name: /Quitar .* de mi mazo/ }).click();
    await expect(page.locator('.placeholder-text', { hasText: 'Aún no hay lecciones guardadas' })).toBeVisible();
  });

  test('una traducción del francés toma el español de la respuesta', async ({ app, gemini, page }) => {
    gemini.reply(TRAD_DESDE_FRANCES);
    await app.generate('traductor', 'input_texto', "Je suis très fatigué aujourd'hui.");
    await app.clickButton('add-card-btn');

    expect(await cards(page)).toMatchObject([{ type: 'phrase', fr: "Je suis très fatigué aujourd'hui.", es: 'Estoy muy cansado hoy.' }]);
  });

  test('las tarjetas se quitan del mazo y el borrado llega a la nube', async ({ app, gemini, page }) => {
    await app.login('A');
    gemini.reply(TRAD_DESDE_ESPANOL);
    await app.generate('traductor', 'input_texto', 'Quisiera un café, por favor.');
    await app.clickButton('add-card-btn');
    await expect.poll(async () => (await app.serverDocs('users/A/flashcards')).length).toBe(1);

    await app.openModule('flashcards_frases');
    await page.getByRole('button', { name: 'Quitar Quisiera un café, por favor. de mi mazo' }).click();
    await expect(page.locator('.deck-section')).toContainText('Mis frases sueltas (0)');
    expect(await cards(page)).toEqual([]);
    await expect.poll(async () => (await app.serverDocs('users/A/flashcards')).length).toBe(0);
  });

  test('el mazo es de cada cuenta y vuelve al iniciar sesión', async ({ app, gemini, page }) => {
    await app.login('A');
    gemini.reply(DICT_JSON);
    await app.generate('diccionario', 'input_palabra', 'Inattendu');
    await app.clickButton('add-card-btn');
    await expect.poll(async () => (await app.serverDocs('users/A/flashcards')).length).toBe(1);

    await app.logout();
    expect(await cards(page)).toEqual([]);
    await app.login('B');
    await app.openModule('flashcards');
    await expect(page.locator('.deck-section')).toContainText('Mis palabras sueltas (0)');
    expect(await app.serverDocs('users/B/flashcards')).toEqual([]);

    await app.logout();
    await app.login('A');
    await expect(page.locator('.deck-section')).toContainText('Mis palabras sueltas (1)');
  });

  test('el botón no aparece en módulos que no crean tarjetas', async ({ app, gemini, page }) => {
    gemini.reply('### Corrección\nTodo bien.');
    await app.generate('corrector', 'input_texto', 'Je suis allé');
    await expect(page.locator('#save-btn')).toBeVisible();
    await expect(addCardBtn(page)).toBeHidden();
  });
});
