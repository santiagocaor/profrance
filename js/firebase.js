import { initializeApp } from "firebase/app";
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged 
} from "firebase/auth";
import { 
  getFirestore, 
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection, 
  doc, 
  setDoc, 
  deleteDoc, 
  onSnapshot, 
  query 
} from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyDNPMd11HldQlqSweyESfAnXqGmpl34ZfM",
  authDomain: "profrance-497a2.firebaseapp.com",
  projectId: "profrance-497a2",
  storageBucket: "profrance-497a2.firebasestorage.app",
  messagingSenderId: "471627181427",
  appId: "1:471627181427:web:c47dd91b117559d6b8a906",
  measurementId: "G-1JEX10SMK0"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Inicializar Firestore con soporte de caché persistente multinavegador (IndexedDB)
let dbInstance;
try {
  dbInstance = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
} catch (e) {
  console.warn("Firestore persistent cache fallback:", e);
  dbInstance = getFirestore(app);
}
export const db = dbInstance;

export async function loginWithGoogle() {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (error) {
    console.error("Error al iniciar sesión con Google:", error);
    throw error;
  }
}

export async function logoutUser() {
  try {
    await signOut(auth);
  } catch (error) {
    console.error("Error al cerrar sesión:", error);
    throw error;
  }
}

export function onAuthChange(callback) {
  return onAuthStateChanged(auth, callback);
}

// ==========================================
// MÓDULO DICCIONARIO - SINCRONIZACIÓN EN LA NUBE
// ==========================================

// Se escribe el documento completo (sin merge): con merge, Firestore fusiona en profundidad
// el mapa `data` y conservaría claves obsoletas de una definición anterior de la palabra.
export async function saveDictionaryWordToCloud(userId, wordItem) {
  if (!userId || !wordItem.id) return;
  const docRef = doc(db, "users", userId, "dictionary", wordItem.id);
  await setDoc(docRef, {
    ...wordItem,
    updatedAt: wordItem.updatedAt || new Date().toISOString()
  });
}

export async function deleteDictionaryWordFromCloud(userId, wordId) {
  if (!userId || !wordId) return;
  const docRef = doc(db, "users", userId, "dictionary", wordId);
  await deleteDoc(docRef);
}

// Convierte un snapshot en { docs: [{ item, pending }], fromCache }.
// `pending` indica que la escritura local aún no fue confirmada por el servidor (podría ser rechazada).
// `fromCache` indica que los datos vienen de la caché local y pueden estar desactualizados.
function toSyncSnapshot(snapshot, sortFn) {
  const docs = snapshot.docs.map((docSnap) => ({
    item: docSnap.data(),
    pending: docSnap.metadata.hasPendingWrites
  }));
  docs.sort((a, b) => sortFn(a.item, b.item));
  return { docs, fromCache: snapshot.metadata.fromCache };
}

export function subscribeToCloudDictionary(userId, callback, onError) {
  if (!userId) return () => {};
  const q = query(
    collection(db, "users", userId, "dictionary")
  );
  // includeMetadataChanges: recibir también el aviso cuando el servidor confirma una escritura pendiente
  return onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
    // Ordenar por fecha descendente (más recientes primero)
    callback(toSyncSnapshot(snapshot, (a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0)));
  }, (error) => {
    console.error("Error en la sincronización en tiempo real del diccionario:", error);
    if (onError) onError(error);
  });
}

// ==========================================
// LECCIONES GUARDADAS - SINCRONIZACIÓN EN LA NUBE
// ==========================================

export async function saveLessonToCloud(userId, lesson) {
  if (!userId || !lesson.id) return;
  const docRef = doc(db, "users", userId, "saved_lessons", lesson.id);
  await setDoc(docRef, {
    ...lesson,
    updatedAt: lesson.updatedAt || new Date().toISOString()
  });
}

export async function deleteLessonFromCloud(userId, lessonId) {
  if (!userId || !lessonId) return;
  const docRef = doc(db, "users", userId, "saved_lessons", lessonId);
  await deleteDoc(docRef);
}

export function subscribeToCloudLessons(userId, callback, onError) {
  if (!userId) return () => {};
  const q = query(
    collection(db, "users", userId, "saved_lessons")
  );
  return onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
    // Ordenar por fecha descendente
    callback(toSyncSnapshot(snapshot, (a, b) => parseInt(b.id || 0, 10) - parseInt(a.id || 0, 10)));
  }, (error) => {
    console.error("Error en la sincronización en tiempo real de lecciones:", error);
    if (onError) onError(error);
  });
}

// ==========================================
// MAZO PERSONAL DE TARJETAS - SINCRONIZACIÓN EN LA NUBE
// ==========================================

export async function saveFlashcardToCloud(userId, card) {
  if (!userId || !card.id) return;
  const docRef = doc(db, "users", userId, "flashcards", card.id);
  await setDoc(docRef, {
    ...card,
    updatedAt: card.updatedAt || new Date().toISOString()
  });
}

export async function deleteFlashcardFromCloud(userId, cardId) {
  if (!userId || !cardId) return;
  const docRef = doc(db, "users", userId, "flashcards", cardId);
  await deleteDoc(docRef);
}

export function subscribeToCloudFlashcards(userId, callback, onError) {
  if (!userId) return () => {};
  const q = query(collection(db, "users", userId, "flashcards"));
  return onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
    // Más recientes primero
    callback(toSyncSnapshot(snapshot, (a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0)));
  }, (error) => {
    console.error("Error en la sincronización en tiempo real de las tarjetas:", error);
    if (onError) onError(error);
  });
}
