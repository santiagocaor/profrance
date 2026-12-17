// Simulado de firebase-auth.js. Los tests cambian de usuario con window.__fb.setUser(...)
const fb = (window.__fb ||= {});
fb.auth = { user: null, listeners: [] };
fb.setUser = (user) => {
  fb.auth.user = user;
  fb.auth.listeners.forEach(cb => cb(user));
};

export function getAuth() { return {}; }
export class GoogleAuthProvider {}
export async function signInWithPopup() {
  fb.setUser({ uid: 'test-user', displayName: 'Test' });
  return { user: fb.auth.user };
}
export async function signOut() { fb.setUser(null); }
export function onAuthStateChanged(_auth, cb) {
  fb.auth.listeners.push(cb);
  setTimeout(() => cb(fb.auth.user), 0);
  return () => { fb.auth.listeners = fb.auth.listeners.filter(l => l !== cb); };
}
