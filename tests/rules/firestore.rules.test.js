// Tests de firestore.rules contra el emulador oficial de Firestore.
// Ejecutar con: npm run test:rules  (arranca el emulador, corre los tests y lo apaga; requiere Java)
import { after, before, beforeEach, describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore';

const OWNER = 'alice';
const OTHER = 'bob';

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-profrance',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') }
  });
});

after(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
});

const dbAs = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();

const lesson = (overrides = {}) => ({
  id: '1734400000000',
  title: 'bonjour',
  content: '### Traducción\nHola',
  module: 'Traductor',
  updatedAt: '2026-12-17T10:00:00.000Z',
  ...overrides
});

const word = (overrides = {}) => ({
  id: 'maison',
  entrada_original: 'maison',
  palabra_raiz: 'maison',
  data: { palabra_raiz: 'maison', traducciones: [{ significado: 'casa' }] },
  isFavorite: false,
  updatedAt: '2026-12-17T10:00:00.000Z',
  ...overrides
});

const lessonRef = (db, uid, id = '1734400000000') => doc(db, 'users', uid, 'saved_lessons', id);
const wordRef = (db, uid, id = 'maison') => doc(db, 'users', uid, 'dictionary', id);

/** Guarda un documento saltándose las reglas (para preparar datos) */
async function seed(path, data) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), path), data);
  });
}

describe('lecciones guardadas', () => {
  test('el dueño puede crear, leer, actualizar y borrar su lección', async () => {
    const db = dbAs(OWNER);
    await assertSucceeds(setDoc(lessonRef(db, OWNER), lesson()));
    await assertSucceeds(getDoc(lessonRef(db, OWNER)));
    await assertSucceeds(setDoc(lessonRef(db, OWNER), lesson({ title: 'otro título' })));
    await assertSucceeds(deleteDoc(lessonRef(db, OWNER)));
  });

  test('moduleId es opcional y debe ser un texto corto', async () => {
    const db = dbAs(OWNER);
    await assertSucceeds(setDoc(lessonRef(db, OWNER), lesson({ moduleId: 'traductor' })));
    await assertFails(setDoc(lessonRef(db, OWNER), lesson({ moduleId: 7 })));
    await assertFails(setDoc(lessonRef(db, OWNER), lesson({ moduleId: '' })));
    await assertFails(setDoc(lessonRef(db, OWNER), lesson({ moduleId: 'x'.repeat(51) })));
  });

  test('updatedAt es opcional', async () => {
    const { updatedAt, ...withoutTimestamp } = lesson();
    await assertSucceeds(setDoc(lessonRef(dbAs(OWNER), OWNER), withoutTimestamp));
  });

  test('otro usuario no puede leer, escribir ni borrar', async () => {
    await seed(`users/${OWNER}/saved_lessons/1734400000000`, lesson());
    const db = dbAs(OTHER);
    await assertFails(getDoc(lessonRef(db, OWNER)));
    await assertFails(setDoc(lessonRef(db, OWNER), lesson()));
    await assertFails(deleteDoc(lessonRef(db, OWNER)));
  });

  test('sin sesión no hay acceso', async () => {
    await seed(`users/${OWNER}/saved_lessons/1734400000000`, lesson());
    const db = dbAs(null);
    await assertFails(getDoc(lessonRef(db, OWNER)));
    await assertFails(setDoc(lessonRef(db, OWNER), lesson()));
  });

  test('el id debe coincidir con el ID del documento', async () => {
    await assertFails(setDoc(lessonRef(dbAs(OWNER), OWNER, 'otro-id'), lesson()));
  });

  test('se rechazan campos desconocidos', async () => {
    await assertFails(setDoc(lessonRef(dbAs(OWNER), OWNER), lesson({ isAdmin: true })));
  });

  test('se rechazan lecciones sin campos obligatorios', async () => {
    const { module, ...withoutModule } = lesson();
    await assertFails(setDoc(lessonRef(dbAs(OWNER), OWNER), withoutModule));
  });

  test('se aplican tipos y tamaños', async () => {
    const db = dbAs(OWNER);
    await assertFails(setDoc(lessonRef(db, OWNER), lesson({ title: 42 })));
    await assertFails(setDoc(lessonRef(db, OWNER), lesson({ title: 'x'.repeat(501) })));
    await assertFails(setDoc(lessonRef(db, OWNER), lesson({ module: 'x'.repeat(151) })));
    await assertFails(setDoc(lessonRef(db, OWNER), lesson({ content: 'x'.repeat(200001) })));
    await assertFails(setDoc(lessonRef(db, OWNER), lesson({ updatedAt: 12345 })));
    await assertSucceeds(setDoc(lessonRef(db, OWNER), lesson({ content: 'x'.repeat(200000) })));
  });

  test('el id no puede superar 100 caracteres', async () => {
    const longId = '1'.repeat(101);
    await assertFails(setDoc(lessonRef(dbAs(OWNER), OWNER, longId), lesson({ id: longId })));
  });
});

describe('diccionario', () => {
  test('el dueño puede guardar, marcar favorita y borrar una palabra', async () => {
    const db = dbAs(OWNER);
    await assertSucceeds(setDoc(wordRef(db, OWNER), word()));
    await assertSucceeds(setDoc(wordRef(db, OWNER), word({ isFavorite: true })));
    await assertSucceeds(getDoc(wordRef(db, OWNER)));
    await assertSucceeds(deleteDoc(wordRef(db, OWNER)));
  });

  test('solo el id es obligatorio', async () => {
    await assertSucceeds(setDoc(wordRef(dbAs(OWNER), OWNER), { id: 'maison' }));
  });

  test('otro usuario no tiene acceso', async () => {
    await seed(`users/${OWNER}/dictionary/maison`, word());
    const db = dbAs(OTHER);
    await assertFails(getDoc(wordRef(db, OWNER)));
    await assertFails(setDoc(wordRef(db, OWNER), word()));
    await assertFails(deleteDoc(wordRef(db, OWNER)));
  });

  test('el id debe coincidir con el ID del documento', async () => {
    await assertFails(setDoc(wordRef(dbAs(OWNER), OWNER, 'chat'), word()));
  });

  test('se rechazan campos desconocidos', async () => {
    await assertFails(setDoc(wordRef(dbAs(OWNER), OWNER), word({ extra: 'x' })));
  });

  test('se aplican tipos y tamaños', async () => {
    const db = dbAs(OWNER);
    await assertFails(setDoc(wordRef(db, OWNER), word({ isFavorite: 'sí' })));
    await assertFails(setDoc(wordRef(db, OWNER), word({ data: 'texto' })));
    await assertFails(setDoc(wordRef(db, OWNER), word({ entrada_original: 'x'.repeat(201) })));
    await assertFails(setDoc(wordRef(db, OWNER), word({ updatedAt: true })));
  });
});

const card = (overrides = {}) => ({
  id: 'w_1a2b3c4d',
  type: 'word',
  fr: 'maison',
  es: 'casa, hogar',
  pronunciation: 'me-són',
  examples: [{ fr: 'Ma maison est petite.', es: 'Mi casa es pequeña.' }],
  updatedAt: '2026-12-17T10:00:00.000Z',
  ...overrides
});

const cardRef = (db, uid, id = 'w_1a2b3c4d') => doc(db, 'users', uid, 'flashcards', id);

describe('mazo de tarjetas', () => {
  test('el dueño puede crear, leer, actualizar y borrar una tarjeta', async () => {
    const db = dbAs(OWNER);
    await assertSucceeds(setDoc(cardRef(db, OWNER), card()));
    await assertSucceeds(getDoc(cardRef(db, OWNER)));
    await assertSucceeds(setDoc(cardRef(db, OWNER), card({ es: 'casa' })));
    await assertSucceeds(deleteDoc(cardRef(db, OWNER)));
  });

  test('una tarjeta de frase solo necesita id, type, fr y es', async () => {
    const id = 'p_0f0f0f0f';
    await assertSucceeds(setDoc(cardRef(dbAs(OWNER), OWNER, id), { id, type: 'phrase', fr: 'Bonjour', es: 'Hola' }));
  });

  test('otro usuario y sin sesión no tienen acceso', async () => {
    await seed('users/alice/flashcards/w_1a2b3c4d', card());
    await assertFails(getDoc(cardRef(dbAs(OTHER), OWNER)));
    await assertFails(setDoc(cardRef(dbAs(OTHER), OWNER), card()));
    await assertFails(deleteDoc(cardRef(dbAs(OTHER), OWNER)));
    await assertFails(getDoc(cardRef(dbAs(null), OWNER)));
  });

  test('el id debe coincidir con el documento y tener el formato w_/p_ + 8 hex', async () => {
    const db = dbAs(OWNER);
    await assertFails(setDoc(cardRef(db, OWNER), card({ id: 'w_ffffffff' })));
    await assertFails(setDoc(cardRef(db, OWNER, 'maison'), card({ id: 'maison' })));
    await assertFails(setDoc(cardRef(db, OWNER, 'x_1a2b3c4d'), card({ id: 'x_1a2b3c4d' })));
  });

  test('se rechazan campos desconocidos y tipos no previstos', async () => {
    const db = dbAs(OWNER);
    await assertFails(setDoc(cardRef(db, OWNER), card({ extra: true })));
    await assertFails(setDoc(cardRef(db, OWNER), card({ type: 'verb' })));
  });

  test('se aplican tipos y tamaños', async () => {
    const db = dbAs(OWNER);
    await assertFails(setDoc(cardRef(db, OWNER), card({ fr: '' })));
    await assertFails(setDoc(cardRef(db, OWNER), card({ es: 'a'.repeat(1001) })));
    await assertFails(setDoc(cardRef(db, OWNER), card({ pronunciation: 'a'.repeat(201) })));
    await assertFails(setDoc(cardRef(db, OWNER), card({ examples: [{}, {}, {}] })));
    await assertFails(setDoc(cardRef(db, OWNER), card({ examples: 'texto' })));
    await assertSucceeds(setDoc(cardRef(db, OWNER), card({ es: 'a'.repeat(1000) })));
  });
});

describe('colecciones no previstas', () => {
  test('settings queda cerrada (la app no la usa)', async () => {
    const db = dbAs(OWNER);
    await assertFails(setDoc(doc(db, 'users', OWNER, 'settings', 'prefs'), { theme: 'dark' }));
    await assertFails(getDoc(doc(db, 'users', OWNER, 'settings', 'prefs')));
  });

  test('el documento raíz del usuario y otras rutas están denegados', async () => {
    const db = dbAs(OWNER);
    await assertFails(setDoc(doc(db, 'users', OWNER), { name: 'alice' }));
    await assertFails(setDoc(doc(db, 'public', 'x'), { a: 1 }));
  });
});
