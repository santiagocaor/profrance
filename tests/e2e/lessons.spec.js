import { test, expect } from './fixtures.js';

const LECTURA_CONTENT = '### Texto en Francés\n<span class="fr-click">Bonjour.</span>\n\n### Traducción al Español\nHola.';
const DICT_CONTENT = JSON.stringify({ entrada_original: 'maison', palabra_raiz: 'maison', traducciones: [{ significado: 'casa' }] });

/** Deja lecciones en localStorage tal como las guardaron versiones anteriores de la app */
async function seedLessons(page, lessons) {
  await page.evaluate((l) => localStorage.setItem('savedLessons', JSON.stringify(l)), lessons);
}

async function openFolder(app, page, name) {
  await app.openModule('saved_lessons');
  await page.locator('.saved-folder', { hasText: name }).click();
}

const folderNames = (page) => page.locator('.saved-folder strong').allTextContents();

test.describe('Módulo de cada lección', () => {
  test('una lección nueva guarda moduleId y lo sube a la nube', async ({ app, gemini }) => {
    await app.login('A');
    gemini.reply('### Traducción\nBonjour');
    await app.generate('traductor', 'input_texto', 'hola');
    await app.clickButton('save-btn');

    expect((await app.lessons())[0]).toMatchObject({ module: 'Traductor', moduleId: 'traductor' });
    await expect.poll(async () => (await app.serverDocs('users/A/saved_lessons'))[0]?.moduleId).toBe('traductor');
  });

  test('al abrir una lección de una lista larga, la vista baja hasta ella', async ({ app, page }) => {
    await seedLessons(page, Array.from({ length: 12 }, (_, i) => ({
      id: String(1700000000000 + i), title: `Lección ${String.fromCharCode(65 + i)}`, module: 'Traductor', moduleId: 'traductor',
      content: `### Traducción\nSalut ${i}`
    })));
    await openFolder(app, page, 'Traductor');
    await page.locator('.saved-card', { hasText: 'Lección L' }).click();
    await expect(app.output()).toContainText('Salut 11');
    await expect(app.output()).toBeInViewport();
  });

  test('las lecciones antiguas sin moduleId se agrupan y se muestran según su módulo', async ({ app, page }) => {
    await seedLessons(page, [
      { id: '1', title: 'Lectura antigua', content: LECTURA_CONTENT, module: 'Práctica de Lectura' },
      { id: '2', title: 'Palabra antigua', content: DICT_CONTENT, module: 'diccionario' },
      { id: '3', title: 'Frase antigua', content: '<span class="fr-click">Bonjour</span>', module: 'Pronunciador y Fonética' },
      { id: '4', title: 'Sin módulo conocido', content: '### Nota\nTexto', module: 'General' },
      { id: '5', title: 'Traducción antigua', content: '### Traducción\nBonjour', module: 'Traductor Inteligente' },
      { id: '6', title: 'Traducción nueva', content: '### Traducción\nSalut', module: 'Traductor', moduleId: 'traductor' }
    ]);
    await app.openModule('saved_lessons');
    expect((await folderNames(page)).sort((a, b) => a.localeCompare(b, 'es'))).toEqual(['Diccionario', 'General', 'Práctica de Lectura', 'Pronunciador', 'Traductor']);

    await page.locator('.saved-folder', { hasText: 'Traductor' }).click();
    await expect(page.locator('.saved-card')).toHaveCount(2);
    await app.openModule('saved_lessons');

    await page.locator('.saved-folder', { hasText: 'Práctica de Lectura' }).click();
    await page.locator('.saved-card', { hasText: 'Lectura antigua' }).click();
    await expect(app.output().locator('.lectura-paragraph-group')).toHaveCount(1);

    await openFolder(app, page, 'Diccionario');
    await page.locator('.saved-card', { hasText: 'Palabra antigua' }).click();
    await expect(app.output().locator('.diccionario-result')).toContainText('casa');

    await openFolder(app, page, 'Pronunciador');
    await page.locator('.saved-card', { hasText: 'Frase antigua' }).click();
    await expect(page.locator('#pronunciador-simple-text')).toHaveValue('Bonjour');
  });

  test('moduleId manda sobre el título guardado (un módulo renombrado no separa sus lecciones)', async ({ app, page }) => {
    await seedLessons(page, [
      { id: '1', title: 'Con título viejo', content: LECTURA_CONTENT, module: 'Lectura (título anterior)', moduleId: 'lectura' },
      { id: '2', title: 'Con título actual', content: LECTURA_CONTENT, module: 'Práctica de Lectura', moduleId: 'lectura' }
    ]);
    await app.openModule('saved_lessons');
    expect(await folderNames(page)).toEqual(['Práctica de Lectura']);

    await page.locator('.saved-folder').click();
    await expect(page.locator('.saved-card')).toHaveCount(2);
    await page.locator('.saved-card', { hasText: 'Con título viejo' }).click();
    await expect(app.output().locator('.lectura-paragraph-group')).toHaveCount(1);
  });

  test('importar un respaldo antiguo deduce el moduleId del título', async ({ app, page }) => {
    const backup = [{ id: '1700000000000', title: 'Diálogo', content: 'texto', module: 'Práctica de Diálogo' }];
    await page.setInputFiles('#import-file', {
      name: 'respaldo.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup))
    });
    await expect.poll(async () => (await app.lessons())[0]?.moduleId).toBe('dialogo');
  });
});

test.describe('Mis Lecciones Guardadas', () => {
  const lesson = (i, title, content, moduleId = 'traductor', module = 'Traductor') =>
    ({ id: String(1700000000000 + i * 1000), title, module, moduleId, content });

  test('las lecciones más nuevas aparecen primero', async ({ app, page }) => {
    await seedLessons(page, [lesson(1, 'Vieja', 'a'), lesson(3, 'Nueva', 'c'), lesson(2, 'Media', 'b')]);
    await openFolder(app, page, 'Traductor');
    await expect(page.locator('.saved-card-title')).toHaveText(['Nueva', 'Media', 'Vieja']);
  });

  test('el buscador encuentra por título y contenido en todas las carpetas, sin importar acentos', async ({ app, page }) => {
    await seedLessons(page, [
      lesson(1, 'Pedir un café', '### Traducción\n<span class="fr-click">Un café, s\'il vous plaît.</span>'),
      lesson(2, 'Pasado compuesto', '### Passé composé\nSe forma con avoir o être.', 'gramatica', 'Decodificador de Gramática'),
      lesson(3, 'Otra cosa', 'nada que ver')
    ]);
    await app.openModule('saved_lessons');
    const search = page.getByRole('searchbox', { name: 'Buscar en las lecciones guardadas' });

    await search.fill('passe compose');
    await expect(page.locator('.saved-card-title')).toHaveText(['Pasado compuesto']);
    await expect(page.locator('.saved-card')).toContainText('Decodificador de Gramática');
    await expect(search).toBeFocused();

    await search.fill('plait');
    await expect(page.locator('.saved-card-title')).toHaveText(['Pedir un café']);

    await search.fill('xyz');
    await expect(page.getByText('No hay lecciones que coincidan')).toBeVisible();

    await search.fill('');
    await expect(page.locator('.saved-folder')).toHaveCount(2);
  });

  test('cambiar el nombre de una lección lo guarda y lo sube a la nube', async ({ app, gemini, page }) => {
    await app.login('A');
    gemini.reply('### Traducción\nBonjour');
    await app.generate('traductor', 'input_texto', 'hola');
    await app.clickButton('save-btn');

    await openFolder(app, page, 'Traductor');
    await page.locator('.saved-rename-btn').click();
    const input = page.getByRole('textbox', { name: 'Nuevo nombre de la lección' });
    await input.fill('Saludos básicos');
    await input.press('Enter');

    await expect(page.locator('.saved-card-title')).toHaveText(['Saludos básicos']);
    expect((await app.lessons())[0].title).toBe('Saludos básicos');
    await expect.poll(async () => (await app.serverDocs('users/A/saved_lessons'))[0]?.title).toBe('Saludos básicos');
  });

  test('Escape cancela el cambio de nombre', async ({ app, page }) => {
    await seedLessons(page, [lesson(1, 'Original', 'a')]);
    await openFolder(app, page, 'Traductor');
    await page.locator('.saved-rename-btn').click();
    const input = page.getByRole('textbox', { name: 'Nuevo nombre de la lección' });
    await input.fill('Otro');
    await input.press('Escape');
    await expect(page.locator('.saved-card-title')).toHaveText(['Original']);
  });
});

test.describe('Navegar por Mis Lecciones Guardadas', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({
    id: String(1700000000000 + i * 1000), title: `Frase número ${i + 1}`, module: 'Traductor', moduleId: 'traductor',
    content: `### Traducción\n<span class="fr-click">Bonjour ${i + 1}</span>`
  }));

  test('al abrir una lección la lista se pliega en una franja con su nombre y se vuelve a la lista', async ({ app, page }) => {
    await page.setViewportSize({ width: 1353, height: 640 });
    await seedLessons(page, many);
    await openFolder(app, page, 'Traductor');
    // Lista compacta: caben al menos 8 lecciones a la vez
    const cardH = (await page.locator('.saved-card').first().boundingBox()).height;
    expect(cardH).toBeLessThan(52);

    await page.locator('.saved-card', { hasText: 'Frase número 3' }).click();
    await expect(page.locator('#input-panel')).toHaveClass(/collapsed/);
    await expect(page.locator('#input-panel-summary-text')).toContainText('Frase número 3 · Traductor');
    await expect(page.locator('.input-panel-back')).toBeVisible();
    await expect(page.locator('#output-content')).toContainText('Bonjour 3');
    await expect(page.locator('#output-content')).toBeInViewport();

    await page.locator('.input-panel-back').click();
    await expect(page.locator('#input-panel')).not.toHaveClass(/collapsed/);
    await expect(page.locator('#input-panel-toggle')).toBeHidden();
    await expect(page.locator('.saved-card.active')).toContainText('Frase número 3');
    await expect(page.locator('.saved-card.active')).toBeInViewport();

    await page.locator('.saved-card', { hasText: 'Frase número 9' }).click();
    await expect(page.locator('#input-panel-summary-text')).toContainText('Frase número 9');
    await expect(page.locator('#output-content')).toContainText('Bonjour 9');
  });
});

test.describe('Títulos cortos al guardar', () => {
  test('con un texto largo se usa el título corto que sugiere la IA, sin mostrar la marca', async ({ app, gemini, page }) => {
    gemini.reply('### Traducción\n<span class="fr-click">Je voudrais savoir si vous avez une chambre libre.</span>\n\n<div class="lesson-title-suggestion">Reservar una habitación</div>');
    await app.generate('traductor', 'input_texto', 'Quisiera saber si ustedes tienen disponible una habitación doble para el fin de semana');
    await app.waitIdle();
    expect(JSON.parse(gemini.calls.at(-1).body).contents.at(-1).parts[0].text).toContain('lesson-title-suggestion');
    await expect(page.locator('#output-content')).not.toContainText('Reservar una habitación');
    await app.clickButton('save-btn');
    const [lesson] = await app.lessons();
    expect(lesson.title).toBe('Reservar una habitación');
    expect(lesson.content).not.toContain('lesson-title-suggestion');
  });

  test('si la IA no da título, se corta en una palabra entera', async ({ app, gemini }) => {
    gemini.reply('### Traducción\n<span class="fr-click">Bonjour</span>');
    await app.generate('traductor', 'input_texto', 'Quisiera saber si ustedes tienen disponible una habitación doble');
    await app.waitIdle();
    await app.clickButton('save-btn');
    const [lesson] = await app.lessons();
    expect(lesson.title).toBe('Quisiera saber si ustedes tienen…');
  });

  test('un título corto escrito por el usuario se respeta y no se pide otro', async ({ app, gemini }) => {
    gemini.reply('### Texto\n<span class="fr-click">Bonjour</span>');
    await app.generate('lectura', 'input_tema', 'Invierno en Montreal');
    await app.waitIdle();
    expect(JSON.parse(gemini.calls.at(-1).body).contents.at(-1).parts[0].text).not.toContain('lesson-title-suggestion');
    await app.clickButton('save-btn');
    expect((await app.lessons())[0].title).toBe('Invierno en Montreal');
  });
});
