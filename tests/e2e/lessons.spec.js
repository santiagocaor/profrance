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
