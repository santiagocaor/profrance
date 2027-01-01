// Simulado de firebase-firestore.js: un "servidor" en memoria más escrituras pendientes.
// Reproduce lo que la app necesita del SDK real:
//  - Las escrituras aparecen primero como pendientes (hasPendingWrites) y luego el servidor
//    las confirma o las rechaza (fb.rejectPaths).
//  - onSnapshot notifica cada cambio, incluidas las confirmaciones.
//  - doc() falla con IDs no válidos, como el SDK real.
// Controles para los tests (window.__fb):
//  server[path][id], rejectPaths, serverDelete(path, id), emitFromCache(path, hiddenIds)
const fb = (window.__fb ||= {});
fb.server = {};
fb.pending = {};
fb.listeners = [];
fb.rejectPaths = new Set();

const WRITE_LATENCY_MS = 30;

function view(path, hiddenIds = []) {
  const merged = { ...(fb.server[path] || {}) };
  const pending = fb.pending[path] || {};
  for (const [id, data] of Object.entries(pending)) {
    if (data === null) delete merged[id]; else merged[id] = data;
  }
  return Object.entries(merged)
    .filter(([id]) => !hiddenIds.includes(id))
    .map(([id, data]) => ({
      data: () => structuredClone(data),
      metadata: { hasPendingWrites: id in pending }
    }));
}

// Misma forma que un QuerySnapshot del SDK: docs, forEach y metadata
function snapshot(path, { fromCache = false, hiddenIds = [] } = {}) {
  const docs = view(path, hiddenIds);
  return { docs, forEach: (fn) => docs.forEach(fn), metadata: { fromCache } };
}

function notify(path, options) {
  fb.listeners
    .filter(l => l.path === path)
    .forEach(l => l.cb(snapshot(path, options)));
}

fb.serverDelete = (path, id) => {
  delete (fb.server[path] || {})[id];
  notify(path);
};
// Simula un snapshot de caché local incompleta (le faltan los documentos hiddenIds)
fb.emitFromCache = (path, hiddenIds) => notify(path, { fromCache: true, hiddenIds });

function splitRef(ref) {
  const i = ref.path.lastIndexOf('/');
  return [ref.path.slice(0, i), ref.path.slice(i + 1)];
}

// Como en el SDK real, la vista local es el servidor más TODAS las escrituras pendientes:
// si hay dos escrituras seguidas al mismo documento, la confirmación de la primera no debe
// ocultar la segunda (antes se borraba su pendiente y la vista volvía un momento al valor viejo).
let writeSeq = 0;
const lastWrite = {};

async function write(ref, data) {
  const [path, id] = splitRef(ref);
  const seq = ++writeSeq;
  lastWrite[ref.path] = seq;
  (fb.pending[path] ||= {})[id] = data;
  notify(path);
  await new Promise(r => setTimeout(r, WRITE_LATENCY_MS));
  if (lastWrite[ref.path] === seq) delete fb.pending[path][id];
  if (fb.rejectPaths.has(path)) {
    notify(path);
    throw new Error('permission-denied');
  }
  if (data === null) delete (fb.server[path] || {})[id];
  else (fb.server[path] ||= {})[id] = structuredClone(data);
  notify(path);
}

export function getFirestore() { return {}; }
export function initializeFirestore() { return {}; }
export function persistentLocalCache() { return {}; }
export function persistentMultipleTabManager() { return {}; }
export function collection(_db, ...segments) { return { path: segments.join('/') }; }
export function doc(_db, ...segments) {
  if (segments.length % 2 !== 0 || segments.some(s => typeof s !== 'string' || !s || s.includes('/'))) {
    throw new Error('Invalid document reference');
  }
  return { path: segments.join('/') };
}
export function query(collectionRef) { return collectionRef; }
export async function setDoc(ref, data) { return write(ref, data); }
export async function deleteDoc(ref) { return write(ref, null); }
export function onSnapshot(q, options, cb) {
  if (typeof options === 'function') cb = options;
  const listener = { path: q.path, cb };
  fb.listeners.push(listener);
  setTimeout(() => cb(snapshot(q.path)), 0);
  return () => { fb.listeners = fb.listeners.filter(l => l !== listener); };
}
