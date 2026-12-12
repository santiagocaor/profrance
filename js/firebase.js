import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { 
  getFirestore, 
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection, 
  doc, 
  setDoc, 
  deleteDoc, 
  updateDoc,
  onSnapshot, 
  query 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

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

export async function saveDictionaryWordToCloud(userId, wordItem) {
  if (!userId || !wordItem.id) return;
  const docRef = doc(db, "users", userId, "dictionary", wordItem.id);
  await setDoc(docRef, {
    ...wordItem,
    updatedAt: new Date().toISOString()
  }, { merge: true });
}

export async function deleteDictionaryWordFromCloud(userId, wordId) {
  if (!userId || !wordId) return;
  const docRef = doc(db, "users", userId, "dictionary", wordId);
  await deleteDoc(docRef);
}

export async function toggleDictionaryFavoriteInCloud(userId, wordId, isFavorite) {
  if (!userId || !wordId) return;
  const docRef = doc(db, "users", userId, "dictionary", wordId);
  await updateDoc(docRef, {
    isFavorite: Boolean(isFavorite),
    updatedAt: new Date().toISOString()
  });
}

export function subscribeToCloudDictionary(userId, callback) {
  if (!userId) return () => {};
  const q = query(
    collection(db, "users", userId, "dictionary")
  );
  return onSnapshot(q, (snapshot) => {
    const cloudWords = [];
    snapshot.forEach((docSnap) => {
      cloudWords.push(docSnap.data());
    });
    // Ordenar por fecha descendente (más recientes primero)
    cloudWords.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
    callback(cloudWords);
  }, (error) => {
    console.error("Error en la sincronización en tiempo real del diccionario:", error);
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
    updatedAt: new Date().toISOString()
  }, { merge: true });
}

export async function deleteLessonFromCloud(userId, lessonId) {
  if (!userId || !lessonId) return;
  const docRef = doc(db, "users", userId, "saved_lessons", lessonId);
  await deleteDoc(docRef);
}

export function subscribeToCloudLessons(userId, callback) {
  if (!userId) return () => {};
  const q = query(
    collection(db, "users", userId, "saved_lessons")
  );
  return onSnapshot(q, (snapshot) => {
    const cloudLessons = [];
    snapshot.forEach((docSnap) => {
      cloudLessons.push(docSnap.data());
    });
    // Ordenar por fecha descendente
    cloudLessons.sort((a, b) => parseInt(b.id || 0) - parseInt(a.id || 0));
    callback(cloudLessons);
  }, (error) => {
    console.error("Error en la sincronización en tiempo real de lecciones:", error);
  });
}
