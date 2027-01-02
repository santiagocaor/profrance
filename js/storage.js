// Datos locales (localStorage) por cuenta, reconciliación con la nube y subida a Firestore
import { saveLessonToCloud, saveDictionaryWordToCloud, saveFlashcardToCloud } from './firebase.js';
import { FLASHCARD_FIELDS, isValidCard } from './flashcards.js';

export const LESSONS_KEY = 'savedLessons';
export const DICT_KEY = 'savedDictionaryWords';
export const FLASHCARDS_KEY = 'savedFlashcards';
// Listas que se sincronizan con la nube y se separan por cuenta en este dispositivo
const SYNCED_LIST_KEYS = [LESSONS_KEY, DICT_KEY, FLASHCARDS_KEY];
// uid de la cuenta a la que pertenecen los datos de trabajo en localStorage (ausente = datos de invitado)
export const LOCAL_OWNER_KEY = 'localDataOwner';

export const stashKey = (baseKey, uid) => `${baseKey}__${uid}`;

// Si no se pudieron separar los datos de otra cuenta (almacenamiento lleno), el espacio de trabajo
// sigue siendo de esa cuenta: mientras tanto la sesión actual no lo ve ni lo cambia.
let localDataLocked = false;
export const isLocalDataLocked = () => localDataLocked;

export class LocalDataLockedError extends Error {
  constructor() {
    super('Los datos locales de este dispositivo son de otra cuenta y no se pueden modificar en esta sesión.');
    this.name = 'LocalDataLockedError';
  }
}

function writeList(key, items) {
  if (localDataLocked) throw new LocalDataLockedError();
  localStorage.setItem(key, JSON.stringify(items));
}

export function getSavedLessons() {
    if (localDataLocked) return [];
    try {
        const saved = localStorage.getItem(LESSONS_KEY);
        const parsed = saved ? JSON.parse(saved) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        console.error("Error leyendo savedLessons de localStorage:", e);
        return [];
    }
}

export function getSavedDictionaryWords() {
  if (localDataLocked) return [];
  try {
    const saved = localStorage.getItem(DICT_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error("Error leyendo savedDictionaryWords de localStorage:", e);
    return [];
  }
}

export function setSavedLessons(lessons) {
  writeList(LESSONS_KEY, lessons);
}

export function setSavedDictionaryWords(words) {
  writeList(DICT_KEY, words);
}

export function getSavedFlashcards() {
  if (localDataLocked) return [];
  return readJsonArray(FLASHCARDS_KEY);
}

export function setSavedFlashcards(cards) {
  writeList(FLASHCARDS_KEY, cards);
}

// Registro de IDs ya sincronizados con Firestore por usuario para no resucitar elementos eliminados en otros dispositivos
export function getSyncedIds(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

export function setSyncedIds(storageKey, idsSet) {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...idsSet]));
  } catch (e) {
    console.warn('No se pudo actualizar registro de IDs sincronizados:', e);
  }
}

export function readJsonArray(key) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Une dos listas por id; en caso de conflicto gana `primary`
export function mergeById(primary, secondary) {
  const ids = new Set(primary.map(i => i && i.id));
  return [...primary, ...secondary.filter(i => i && !ids.has(i.id))];
}

// Aparta los datos de trabajo de `uid` a sus claves propias y deja vacío el espacio de trabajo,
// para que otra cuenta que inicie sesión en este dispositivo no los vea ni los suba a su nube.
// Cada lista se copia primero y su original solo se borra cuando la copia ya está guardada: si una
// escritura falla (p. ej. almacenamiento lleno) todo vuelve a su estado anterior y nada se pierde.
export function stashLocalDataFor(uid) {
  const moved = [];
  try {
    for (const key of SYNCED_LIST_KEYS) {
      const original = localStorage.getItem(key);
      if (original === null) continue;
      const sKey = stashKey(key, uid);
      const previousStash = localStorage.getItem(sKey);
      const merged = JSON.stringify(mergeById(readJsonArray(sKey), JSON.parse(original || '[]')));
      localStorage.setItem(sKey, merged);
      moved.push({ key, original, sKey, previousStash });
      localStorage.removeItem(key);
    }
    return true;
  } catch (e) {
    console.error('No se pudieron apartar los datos locales de la cuenta anterior:', e);
    moved.reverse().forEach(move => {
      try {
        undoStashMove(move);
      } catch (err) {
        // Los datos de esta lista siguen completos en su copia apartada: se recuperan cuando
        // la cuenta vuelve a entrar o se completan al apartarlos de nuevo
        console.error(`No se pudo devolver ${move.key} al espacio de trabajo:`, err);
      }
    });
    return false;
  }
}

// Deshace el traslado de una lista. La copia apartada solo vuelve a su estado anterior cuando
// el original ya está restaurado: si no cabe, los datos siguen completos en la copia apartada.
function undoStashMove({ key, original, sKey, previousStash }) {
  if (localStorage.getItem(key) !== original) localStorage.setItem(key, original);
  if (previousStash === null) localStorage.removeItem(sKey);
  else localStorage.setItem(sKey, previousStash);
}

// Devuelve al espacio de trabajo los datos apartados de `uid`. Las copias apartadas solo se borran
// cuando todo está ya escrito (y, con `setOwner`, la cuenta registrada como dueña); ante un fallo
// se deshacen las escrituras y las copias apartadas quedan intactas.
function restoreStashFor(uid, { setOwner = false } = {}) {
  const written = [];
  try {
    for (const key of SYNCED_LIST_KEYS) {
      const stashed = readJsonArray(stashKey(key, uid));
      if (stashed.length === 0) continue;
      const previous = localStorage.getItem(key);
      localStorage.setItem(key, JSON.stringify(mergeById(stashed, readJsonArray(key))));
      written.push({ key, previous });
    }
    if (setOwner) localStorage.setItem(LOCAL_OWNER_KEY, uid);
  } catch (e) {
    console.error('No se pudieron restaurar los datos locales de la cuenta:', e);
    written.reverse().forEach(({ key, previous }) => {
      try {
        if (previous === null) localStorage.removeItem(key);
        else localStorage.setItem(key, previous);
      } catch (err) {
        console.error(`No se pudo deshacer la restauración de ${key}:`, err);
      }
    });
    return false;
  }
  SYNCED_LIST_KEYS.forEach(key => localStorage.removeItem(stashKey(key, uid)));
  return true;
}

// Prepara el espacio de trabajo local para la cuenta `uid`. Devuelve false si no es seguro sincronizar.
export function adoptLocalDataFor(uid) {
  localDataLocked = !prepareLocalDataFor(uid);
  return !localDataLocked;
}

function prepareLocalDataFor(uid) {
  const owner = localStorage.getItem(LOCAL_OWNER_KEY);
  if (owner === uid) {
    // Recupera lo que haya quedado apartado tras un traslado interrumpido
    restoreStashFor(uid);
    return true;
  }

  // Los datos de trabajo son de otra cuenta (p. ej. la sesión caducó sin pasar por logout): apartarlos
  if (owner && !stashLocalDataFor(owner)) return false;

  // Lo que queda son datos de invitado (creados sin sesión): se adoptan y se suben a esta cuenta.
  // Se recuperan además los datos apartados de esta misma cuenta en un cierre de sesión anterior.
  return restoreStashFor(uid, { setOwner: true });
}

// Al cerrar sesión, los datos de la cuenta se apartan para que no se mezclen con los de otra cuenta
export function releaseLocalData() {
  // Sin sesión el espacio de trabajo vuelve a estar disponible (como antes de iniciarla)
  localDataLocked = false;
  const owner = localStorage.getItem(LOCAL_OWNER_KEY);
  if (!owner) return;
  if (stashLocalDataFor(owner)) {
    localStorage.removeItem(LOCAL_OWNER_KEY);
  }
}

/**
 * Combina un snapshot de Firestore con los datos locales sin perder nada que no haya llegado al servidor.
 *  - syncedIds: IDs que el servidor CONFIRMÓ alguna vez (no solo escrituras locales pendientes).
 *  - Local, ausente de la nube y nunca confirmado  => nuevo o rechazado por el servidor: se conserva.
 *  - Local, ausente de la nube y confirmado antes  => borrado en otro dispositivo: se elimina
 *    (salvo si el snapshot viene de caché, que puede estar incompleta).
 */
export function reconcileWithCloud(syncSnapshot, localItems, syncedKey, isDuplicate = () => false) {
  const { docs, fromCache } = syncSnapshot;
  const cloudItems = docs.map(d => d.item);
  const cloudIds = new Set(cloudItems.map(i => i.id));
  const previouslySynced = getSyncedIds(syncedKey);

  const localOnly = localItems.filter(local =>
    local && local.id &&
    !cloudIds.has(local.id) &&
    (fromCache || !previouslySynced.has(local.id)) &&
    !cloudItems.some(c => isDuplicate(c, local))
  );

  const confirmedIds = docs.filter(d => !d.pending).map(d => d.item.id);
  const newSynced = fromCache ? new Set([...previouslySynced, ...confirmedIds]) : new Set(confirmedIds);
  setSyncedIds(syncedKey, newSynced);

  // Solo se suben los que nunca estuvieron en el servidor
  const toUpload = localOnly.filter(l => !previouslySynced.has(l.id));
  return { finalItems: [...cloudItems, ...localOnly], toUpload };
}

// Reglas de IDs de documento de Firestore (y límites de firestore.rules)
export function isValidDocId(id, maxLen) {
  return typeof id === 'string'
    && id.length > 0
    && id.length <= maxLen
    && !id.includes('/')
    && id !== '.' && id !== '..'
    && !/^__.*__$/.test(id);
}

export function makeDictionaryId(word) {
  let id = String(word).toLowerCase().replace(/[^a-z0-9àâäéèêëîïôöùûüçñ_-]/gi, '_').substring(0, 150);
  if (!isValidDocId(id, 150)) id = `w_${id}`.substring(0, 150);
  return id;
}

// Comprueba los límites de firestore.rules antes de subir, para no generar escrituras que serán rechazadas
export function isLessonUploadable(lesson) {
  return isValidDocId(lesson.id, 100)
    && typeof lesson.title === 'string' && lesson.title.length <= 500
    && typeof lesson.content === 'string' && lesson.content.length <= 200000
    && typeof lesson.module === 'string' && lesson.module.length <= 150
    && (lesson.moduleId === undefined || (typeof lesson.moduleId === 'string' && lesson.moduleId.length > 0 && lesson.moduleId.length <= 50));
}

// Solo se envían los campos que admite firestore.rules (hasOnly): datos antiguos con campos
// extra en localStorage no deben provocar escrituras rechazadas.
export function pickDefined(obj, keys) {
  const out = {};
  keys.forEach(k => { if (obj[k] !== undefined) out[k] = obj[k]; });
  return out;
}

// ==========================================
// ESTADO DE LAS ESCRITURAS EN LA NUBE
// ==========================================
// El indicador "Sincronizado con la nube" solo debe aparecer si no queda nada por subir: se
// cuentan las escrituras en curso y las que fallaron (o que no caben en la nube) en esta sesión.
const cloudWrites = { pending: 0, failed: 0, generation: 0 };
const cloudWriteListeners = new Set();

export function cloudWriteStatus() {
  return { pending: cloudWrites.pending, failed: cloudWrites.failed };
}

export function onCloudWriteStatusChange(callback) {
  cloudWriteListeners.add(callback);
  return () => cloudWriteListeners.delete(callback);
}

function notifyCloudWrites() {
  const status = cloudWriteStatus();
  cloudWriteListeners.forEach(cb => cb(status));
}

// Al cambiar de cuenta se empieza de cero; lo que termine de una sesión anterior ya no cuenta
export function resetCloudWriteStatus() {
  cloudWrites.generation++;
  cloudWrites.pending = 0;
  cloudWrites.failed = 0;
  notifyCloudWrites();
}

export function markCloudWriteFailed() {
  cloudWrites.failed++;
  notifyCloudWrites();
}

// Sigue una escritura (subida o borrado) hasta que el servidor la confirma o la rechaza
export function trackCloudWrite(promise, errorMessage) {
  const generation = cloudWrites.generation;
  cloudWrites.pending++;
  notifyCloudWrites();
  return Promise.resolve(promise).then(
    () => {},
    (e) => {
      console.error(errorMessage, e);
      if (generation === cloudWrites.generation) cloudWrites.failed++;
    }
  ).finally(() => {
    if (generation !== cloudWrites.generation) return;
    cloudWrites.pending--;
    notifyCloudWrites();
  });
}

export function uploadLesson(uid, lesson) {
  if (!isLessonUploadable(lesson)) {
    console.warn(`La lección "${lesson.title}" excede los límites de la nube; se conserva solo en este dispositivo.`);
    markCloudWriteFailed();
    return;
  }
  const payload = pickDefined(lesson, ['id', 'title', 'content', 'module', 'moduleId', 'updatedAt']);
  trackCloudWrite(saveLessonToCloud(uid, payload), "Error guardando lección en la nube:");
}

export function uploadDictionaryWord(uid, wordItem) {
  if (!isValidDocId(wordItem.id, 150)) {
    console.warn(`ID de palabra no válido para la nube: ${wordItem.id}`);
    markCloudWriteFailed();
    return;
  }
  const payload = pickDefined(wordItem, ['id', 'entrada_original', 'palabra_raiz', 'data', 'isFavorite', 'updatedAt']);
  trackCloudWrite(saveDictionaryWordToCloud(uid, payload), "Error guardando palabra en la nube:");
}

export function uploadFlashcard(uid, card) {
  if (!isValidCard(card)) {
    console.warn(`La tarjeta "${card && card.fr}" excede los límites de la nube; se conserva solo en este dispositivo.`);
    markCloudWriteFailed();
    return;
  }
  const payload = pickDefined(card, FLASHCARD_FIELDS);
  trackCloudWrite(saveFlashcardToCloud(uid, payload), "Error guardando tarjeta en la nube:");
}
