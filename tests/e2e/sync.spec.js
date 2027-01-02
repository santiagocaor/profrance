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

const syncStatus = (page) => page.locator('#cloud-sync-status');

/** Cuota simulada por tamaño (como la de los navegadores): solo quedan `room` caracteres libres */
async function limitStorage(page, room) {
  await page.evaluate((room) => {
    const used = () => Object.keys(localStorage).reduce((n, k) => n + k.length + localStorage.getItem(k).length, 0);
    const limit = used() + room;
    const realSet = Storage.prototype.setItem;
    window.__quotaOn = true;
    Storage.prototype.setItem = function (key, value) {
      const current = localStorage.getItem(key);
      const delta = key.length + String(value).length - (current === null ? 0 : key.length + current.length);
      if (window.__quotaOn && used() + delta > limit) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      return realSet.call(this, key, value);
    };
  }, room);
}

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

  test('con el almacenamiento lleno, apartar los datos al cerrar sesión no pierde nada', async ({ app, gemini, page }) => {
    await app.login('A');
    await saveLesson(app, gemini, 'Lección de A');
    await expect.poll(async () => (await app.serverDocs(LESSONS_A)).length).toBe(1);
    // Un mazo más grande que las lecciones: su copia no cabrá, después de haber apartado las lecciones
    const cards = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, type: 'word', fr: `mot${i}`.padEnd(60, 'x'), es: 'palabra' }));
    await page.evaluate((cards) => localStorage.setItem('savedFlashcards', JSON.stringify(cards)), cards);

    // Cuota simulada por tamaño (como la de los navegadores): solo queda sitio para una copia de las lecciones
    await page.evaluate(() => {
      const used = () => Object.keys(localStorage).reduce((n, k) => n + k.length + localStorage.getItem(k).length, 0);
      const limit = used() + localStorage.getItem('savedLessons').length + 100;
      const realSet = Storage.prototype.setItem;
      window.__quotaOn = true;
      Storage.prototype.setItem = function (key, value) {
        const current = localStorage.getItem(key);
        const delta = key.length + String(value).length - (current === null ? 0 : key.length + current.length);
        if (window.__quotaOn && used() + delta > limit) throw new DOMException('Quota exceeded', 'QuotaExceededError');
        return realSet.call(this, key, value);
      };
    });

    await app.logout();
    await page.waitForTimeout(100);
    // Cada dato sigue en el espacio de trabajo o en la copia apartada de A, y A sigue siendo la dueña
    const kept = await page.evaluate(() => {
      const read = (k) => JSON.parse(localStorage.getItem(k) || '[]');
      return {
        lessons: [...read('savedLessons'), ...read('savedLessons__A')].map(l => l.content),
        cards: [...new Set([...read('savedFlashcards'), ...read('savedFlashcards__A')].map(c => c.id))],
        owner: localStorage.getItem('localDataOwner')
      };
    });
    expect(kept.lessons).toContainEqual(expect.stringContaining('Lección de A'));
    expect(kept.cards).toHaveLength(cards.length);
    expect(kept.owner).toBe('A');

    // Con espacio de nuevo, otra cuenta no ve los datos y la cuenta original los recupera todos
    await page.evaluate(() => { window.__quotaOn = false; });
    await app.login('B');
    await expect.poll(async () => (await app.lessons()).length).toBe(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('savedFlashcards') || '[]'))).toEqual([]);
    await app.logout();
    await app.login('A');
    await expect.poll(async () => contents(await app.lessons())).toEqual([expect.stringContaining('Lección de A')]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('savedFlashcards')).length)).toBe(cards.length);
  });

  test('si no se pueden apartar los datos de otra cuenta, la nueva sesión no los ve, ni guarda ni sube nada', async ({ app, gemini, page }) => {
    // Datos de trabajo de A que no se apartaron al cerrar sesión (p. ej. la sesión caducó)
    const lessonA = { id: '1700000000000', title: 'De A', content: 'lección de A '.padEnd(800, 'x'), module: 'Traductor' };
    const wordA = { id: 'chat', entrada_original: 'chat', palabra_raiz: 'chat', data: { palabra_raiz: 'chat' }, isFavorite: false };
    await page.evaluate(({ lessonA, wordA }) => {
      localStorage.setItem('localDataOwner', 'A');
      localStorage.setItem('savedLessons', JSON.stringify([lessonA]));
      localStorage.setItem('savedDictionaryWords', JSON.stringify([wordA]));
    }, { lessonA, wordA });
    const before = await page.evaluate(() => ({ ...localStorage }));
    // No cabe la copia apartada de las lecciones
    await limitStorage(page, 200);

    await app.login('B');
    await expect(syncStatus(page)).toContainText('Sincronización desactivada');
    await app.openModule('saved_lessons');
    await expect(app.output()).not.toContainText('lección de A');

    // Consultar la palabra de A y marcarla como favorita, guardar una lección y añadir una tarjeta
    gemini.reply(JSON.stringify({ entrada_original: 'chat', palabra_raiz: 'chat', traducciones: [{ significado: 'gato' }] }));
    await app.generate('diccionario', 'input_palabra', 'chat');
    await app.clickButton('favorite-btn');
    await saveLesson(app, gemini, 'Lección de B');
    await app.clickButton('add-card-btn');
    await page.waitForTimeout(150);

    for (const list of ['saved_lessons', 'dictionary', 'flashcards']) {
      expect(await app.serverDocs(`users/B/${list}`), `nada sube a la nube de B (${list})`).toEqual([]);
    }
    // Los datos de A siguen intactos en el dispositivo
    const after = await page.evaluate(() => ({ ...localStorage }));
    for (const key of ['localDataOwner', 'savedLessons', 'savedDictionaryWords', 'savedFlashcards']) {
      expect(after[key], key).toEqual(before[key]);
    }
  });

  test('el indicador dice "Sincronizado" solo cuando no queda nada por subir', async ({ app, gemini, page }) => {
    await app.login('A');
    await expect(syncStatus(page)).toContainText('Sincronizado con la nube');

    gemini.reply('### Traducción\nBonjour');
    await app.generate('traductor', 'input_texto', 'hola');
    // Justo al guardar, la subida está en curso
    const statusOnSave = await page.evaluate(() => {
      document.getElementById('save-btn').click();
      return document.getElementById('cloud-sync-status').textContent;
    });
    expect(statusOnSave).toContain('Sincronizando');
    await expect(syncStatus(page)).toContainText('Sincronizado con la nube');
    expect(await app.serverDocs(LESSONS_A)).toHaveLength(1);
  });

  test('si una subida falla, el indicador avisa de que hay cambios sin guardar en la nube', async ({ app, gemini, page }) => {
    await app.login('A');
    await expect(syncStatus(page)).toContainText('Sincronizado con la nube');
    await page.evaluate((p) => window.__fb.rejectPaths.add(p), LESSONS_A);

    await saveLesson(app, gemini, 'Lección rechazada');
    await expect(syncStatus(page)).toContainText('Hay cambios sin guardar en la nube');
    // Sigue avisando aunque lleguen más datos del servidor (p. ej. del diccionario)
    await page.evaluate(() => window.__fb.serverDelete('users/A/dictionary', 'nada'));
    await page.waitForTimeout(100);
    await expect(syncStatus(page)).toContainText('Hay cambios sin guardar en la nube');

    // Otra cuenta empieza de cero
    await app.logout();
    await app.login('B');
    await expect(syncStatus(page)).toContainText('Sincronizado con la nube');
  });

  test('si se interrumpe un traslado, la cuenta recupera lo apartado al volver a entrar', async ({ app, page }) => {
    await page.evaluate(() => {
      localStorage.setItem('localDataOwner', 'A');
      localStorage.setItem('savedLessons__A', JSON.stringify([{ id: '1700000000000', title: 'Apartada', content: 'lección apartada', module: 'Traductor' }]));
    });
    await app.login('A');
    await expect.poll(async () => contents(await app.lessons())).toEqual(['lección apartada']);
    expect(await page.evaluate(() => localStorage.getItem('savedLessons__A'))).toBeNull();
  });
});
