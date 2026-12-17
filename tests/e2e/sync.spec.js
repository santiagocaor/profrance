import { test, expect } from './fixtures.js';

const LESSONS_A = 'users/A/saved_lessons';
const LESSONS_B = 'users/B/saved_lessons';
const DICT_A = 'users/A/dictionary';

/** Genera una respuesta en el Traductor y la guarda como lección */
async function saveLesson(app, gemini, text) {
  gemini.reply(`### Traducción\n${text}`);
  await app.generate('traductor', 'input_texto', text);
  await app.clickButton('save-btn');
}

const contents = (items) => items.map(i => i.content);

test.describe('Sincronización con la nube', () => {
  test('una escritura rechazada por el servidor no borra la lección local y se reintenta al volver a entrar', async ({ app, gemini, page }) => {
    await app.login('A');
    await page.evaluate((p) => window.__fb.rejectPaths.add(p), LESSONS_A);

    await saveLesson(app, gemini, 'Lección rechazada');
    // Tras el rechazo (y los snapshots que lo acompañan) la lección sigue en local
    await page.waitForTimeout(150);
    expect(contents(await app.lessons())).toContainEqual(expect.stringContaining('Lección rechazada'));
    expect(await app.serverDocs(LESSONS_A)).toEqual([]);

    // Siguiente sesión, con el servidor aceptando: se sube
    await page.evaluate(() => window.__fb.rejectPaths.clear());
    await app.logout();
    await app.login('A');
    await expect.poll(async () => contents(await app.serverDocs(LESSONS_A)))
      .toContainEqual(expect.stringContaining('Lección rechazada'));
  });

  test('los datos creados sin sesión se suben a la cuenta al iniciar sesión', async ({ app, gemini }) => {
    await saveLesson(app, gemini, 'Lección de invitado');
    await app.login('A');
    await expect.poll(async () => contents(await app.serverDocs(LESSONS_A)))
      .toContainEqual(expect.stringContaining('Lección de invitado'));
  });

  test('solo se suben los campos que admiten las reglas de Firestore', async ({ app, page }) => {
    // Datos antiguos en localStorage con campos que firestore.rules rechazaría (hasOnly)
    await page.evaluate(() => {
      localStorage.setItem('savedLessons', JSON.stringify([
        { id: '1700000000000', title: 'Antigua', content: 'contenido antiguo', module: 'Traductor', legacyField: true }
      ]));
      localStorage.setItem('savedDictionaryWords', JSON.stringify([
        { id: 'chat', entrada_original: 'chat', palabra_raiz: 'chat', data: {}, isFavorite: false, legacyField: 1 }
      ]));
    });
    await app.login('A');

    await expect.poll(async () => (await app.serverDocs(LESSONS_A))[0])
      .toEqual({ id: '1700000000000', title: 'Antigua', content: 'contenido antiguo', module: 'Traductor', updatedAt: expect.any(String) });
    await expect.poll(async () => Object.keys((await app.serverDocs(DICT_A))[0] || {}).sort())
      .toEqual(['data', 'entrada_original', 'id', 'isFavorite', 'palabra_raiz', 'updatedAt']);
  });

  test('las cuentas no comparten datos en el mismo dispositivo', async ({ app, gemini }) => {
    await app.login('A');
    await saveLesson(app, gemini, 'Lección de A');
    await expect.poll(async () => (await app.serverDocs(LESSONS_A)).length).toBe(1);

    await app.logout();
    await expect.poll(async () => (await app.lessons()).length, { message: 'al cerrar sesión el espacio local queda vacío' }).toBe(0);

    await app.login('B');
    await saveLesson(app, gemini, 'Lección de B');
    await expect.poll(async () => contents(await app.serverDocs(LESSONS_B))).toEqual([expect.stringContaining('Lección de B')]);
    expect(contents(await app.lessons())).not.toContainEqual(expect.stringContaining('Lección de A'));

    await app.logout();
    await app.login('A');
    await expect.poll(async () => contents(await app.lessons())).toEqual([expect.stringContaining('Lección de A')]);
    expect(contents(await app.serverDocs(LESSONS_A))).not.toContainEqual(expect.stringContaining('Lección de B'));
  });

  test('una lección borrada en otro dispositivo desaparece de local', async ({ app, gemini, page }) => {
    await app.login('A');
    await saveLesson(app, gemini, 'Lección a borrar');
    await expect.poll(async () => (await app.serverDocs(LESSONS_A)).length).toBe(1);
    const [lesson] = await app.serverDocs(LESSONS_A);

    await page.evaluate(({ p, id }) => window.__fb.serverDelete(p, id), { p: LESSONS_A, id: lesson.id });
    await expect.poll(async () => (await app.lessons()).length).toBe(0);
  });

  test('un snapshot de caché incompleta no borra datos locales', async ({ app, gemini, page }) => {
    await app.login('A');
    await saveLesson(app, gemini, 'Lección en caché');
    await expect.poll(async () => (await app.serverDocs(LESSONS_A)).length).toBe(1);
    const [lesson] = await app.serverDocs(LESSONS_A);

    await page.evaluate(({ p, id }) => window.__fb.emitFromCache(p, [id]), { p: LESSONS_A, id: lesson.id });
    await page.waitForTimeout(100);
    expect((await app.lessons()).map(l => l.id)).toContain(lesson.id);
  });

  test('la importación sanea IDs no válidos y sube los datos', async ({ app, page }) => {
    await app.login('A');
    const backup = {
      version: 2,
      lessons: [{ id: '../otro/usuario', title: 'Importada', content: 'contenido importado', module: 'Traductor' }],
      dictionary: [{ id: 'a/b', entrada_original: 'maison', data: { palabra_raiz: 'maison' } }]
    };
    await page.setInputFiles('#import-file', {
      name: 'respaldo.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup))
    });

    await expect.poll(async () => contents(await app.serverDocs(LESSONS_A))).toEqual(['contenido importado']);
    const [imported] = await app.serverDocs(LESSONS_A);
    expect(imported.id).not.toContain('/');
    await expect.poll(async () => (await app.serverDocs(DICT_A)).map(w => w.id)).toEqual(['maison']);
  });

  test('marcar una palabra como favorita guarda el documento completo en la nube', async ({ app, gemini }) => {
    await app.login('A');
    gemini.reply(JSON.stringify({ entrada_original: 'chat', palabra_raiz: 'chat', traducciones: [{ significado: 'gato' }] }));
    await app.generate('diccionario', 'input_palabra', 'chat');
    await expect.poll(async () => (await app.serverDocs(DICT_A)).length).toBe(1);

    await app.clickButton('favorite-btn');
    await expect.poll(async () => (await app.serverDocs(DICT_A))[0]).toMatchObject({
      id: 'chat', isFavorite: true, data: { traducciones: [{ significado: 'gato' }] }
    });
  });
});
