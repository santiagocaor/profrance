import { marked } from 'marked';
import DOMPurify from 'dompurify';

// ==========================================
// ACCESIBILIDAD
// ==========================================
// Los iconos de Material Symbols son texto ("content_copy", "close"...): un lector de pantalla
// los leería en voz alta. Se ocultan, y los botones que solo tienen icono toman su nombre del `title`.
function hideDecorativeIcons(root) {
  const icons = root.matches?.('.material-symbols-outlined') ? [root] : [];
  icons.push(...(root.querySelectorAll?.('.material-symbols-outlined') ?? []));
  icons.forEach(icon => {
    if (!icon.matches('button, [role="button"]')) icon.setAttribute('aria-hidden', 'true');
  });
}
hideDecorativeIcons(document.body);
new MutationObserver(mutations => {
  mutations.forEach(m => m.addedNodes.forEach(node => {
    if (node.nodeType === Node.ELEMENT_NODE) hideDecorativeIcons(node);
  }));
}).observe(document.body, { childList: true, subtree: true });

// Elementos que no son <button> pero actúan como botones: alcanzables con Tab y activables con Enter o Espacio
function makeKeyboardButton(el) {
  el.setAttribute('role', 'button');
  el.tabIndex = 0;
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  if (!(e.target instanceof Element) || !e.target.matches('[role="button"]')) return;
  e.preventDefault();
  e.target.click();
});
import { modules } from './js/modules.js';
import { generateContent, geminiFetch } from './js/api.js';
import { 
  loginWithGoogle, 
  logoutUser, 
  onAuthChange, 
  saveLessonToCloud, 
  deleteLessonFromCloud, 
  subscribeToCloudLessons,
  saveDictionaryWordToCloud,
  deleteDictionaryWordFromCloud,
  subscribeToCloudDictionary
} from './js/firebase.js';

let currentModule = modules[0];
let currentResponseText = '';

const dom = {
  nav: document.getElementById('module-nav'),
  title: document.getElementById('current-module-title'),
  desc: document.getElementById('current-module-desc'),
  dynamicInputs: document.getElementById('dynamic-inputs'),
  form: document.getElementById('input-form'),
  outputContent: document.getElementById('output-content'),
  loading: document.getElementById('loading'),
  submitBtn: document.getElementById('submit-btn'),
  apiKeyInput: document.getElementById('api-key'),
  saveBtn: document.getElementById('save-btn'),
  favoriteBtn: document.getElementById('favorite-btn'),
  mobileMenuBtn: document.getElementById('mobile-menu-btn'),
  closeSidebarBtn: document.getElementById('close-sidebar-btn'),
  sidebar: document.querySelector('.sidebar'),
  sidebarBackdrop: document.getElementById('sidebar-backdrop'),
  inputPanel: document.getElementById('input-panel'),
  inputPanelToggle: document.getElementById('input-panel-toggle'),
  inputPanelSummaryText: document.getElementById('input-panel-summary-text'),
  btnToggleInputPanel: document.getElementById('btn-toggle-input-panel'),
  outputPanel: document.querySelector('.output-panel'),
  exportBtn: document.getElementById('export-btn'),
  importBtn: document.getElementById('import-btn'),
  importFile: document.getElementById('import-file'),
  copyBtn: document.getElementById('copy-btn'),
  exportHtmlBtn: document.getElementById('export-html-btn'),
  googleLoginBtn: document.getElementById('google-login-btn'),
  googleLogoutBtn: document.getElementById('google-logout-btn'),
  authLoggedOut: document.getElementById('auth-logged-out'),
  authLoggedIn: document.getElementById('auth-logged-in'),
  userAvatar: document.getElementById('user-avatar'),
  userName: document.getElementById('user-name'),
  cloudSyncStatus: document.getElementById('cloud-sync-status'),
};

let currentLessonTitle = '';
// Lección cargada desde "Mis Lecciones Guardadas" (null si lo mostrado viene de una respuesta nueva)
let currentLoadedLesson = null;
let chatHistory = [];
let currentChatLevel = '';
let currentChatTopic = '';
let chatSessionId = 0;
let currentAudioRate = 0.9;
let pronunciadorAudioRate = 1.0;
let currentUser = null;
let unsubscribeCloudSync = null;
let unsubscribeDictSync = null;
let currentDictionaryWord = null;

// Control de peticiones a Gemini: cada envío recibe un id; al cambiar de módulo se invalida,
// de modo que una respuesta que llegue tarde se descarta en vez de pintarse en otro módulo.
let activeRequestId = 0;
let requestInFlight = false;

function cancelActiveRequest() {
  activeRequestId++;
  requestInFlight = false;
  setLoading(false);
}

// Feedback temporal seguro en botones de acción (evita atascarse en check_circle con doble clic)
function showButtonFeedback(btn, durationMs = 2000) {
  if (!btn) return;
  if (!btn.dataset.originalHtml) {
    btn.dataset.originalHtml = btn.innerHTML;
  }
  if (btn.dataset.feedbackTimer) {
    clearTimeout(Number(btn.dataset.feedbackTimer));
  }
  btn.innerHTML = '<span class="material-symbols-outlined">check_circle</span>';
  const timerId = setTimeout(() => {
    btn.innerHTML = btn.dataset.originalHtml;
    delete btn.dataset.feedbackTimer;
  }, durationMs);
  btn.dataset.feedbackTimer = String(timerId);
}

// Utilidad para escapar HTML en mensajes de error y textos dinámicos (prevención XSS)
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

// Documento inerte (sin contexto de navegación): el HTML que se asigna en él no carga
// recursos ni ejecuta manejadores como onerror/onload. Un <div> creado con
// document.createElement SÍ los ejecuta aunque no esté insertado en la página, por eso
// todo procesamiento intermedio de HTML no sanitizado (salida del modelo) debe pasar por aquí.
const inertDocument = document.implementation.createHTMLDocument('');

function parseInertHtml(html) {
  const container = inertDocument.createElement('div');
  container.innerHTML = html;
  return container;
}

// Sanitización centralizada de HTML (DOMPurify va incluido en la compilación, no depende de un CDN)
function sanitizeHtml(html, extraAttrs = []) {
  return DOMPurify.sanitize(html, { ADD_ATTR: ['class', 'style', 'title', ...extraAttrs] });
}

// Registro de IDs ya sincronizados con Firestore por usuario para no resucitar elementos eliminados en otros dispositivos
function getSyncedIds(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function setSyncedIds(storageKey, idsSet) {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...idsSet]));
  } catch (e) {
    console.warn('No se pudo actualizar registro de IDs sincronizados:', e);
  }
}

// ==========================================
// DATOS LOCALES POR CUENTA Y RECONCILIACIÓN CON LA NUBE
// ==========================================

const LESSONS_KEY = 'savedLessons';
const DICT_KEY = 'savedDictionaryWords';
// uid de la cuenta a la que pertenecen los datos de trabajo en localStorage (ausente = datos de invitado)
const LOCAL_OWNER_KEY = 'localDataOwner';

const stashKey = (baseKey, uid) => `${baseKey}__${uid}`;

function readJsonArray(key) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Une dos listas por id; en caso de conflicto gana `primary`
function mergeById(primary, secondary) {
  const ids = new Set(primary.map(i => i && i.id));
  return [...primary, ...secondary.filter(i => i && !ids.has(i.id))];
}

// Aparta los datos de trabajo de `uid` a sus claves propias y deja vacío el espacio de trabajo,
// para que otra cuenta que inicie sesión en este dispositivo no los vea ni los suba a su nube.
function stashLocalDataFor(uid) {
  const lessons = localStorage.getItem(LESSONS_KEY);
  const dict = localStorage.getItem(DICT_KEY);
  try {
    // Se borra antes de escribir para no duplicar el uso de cuota de localStorage
    localStorage.removeItem(LESSONS_KEY);
    localStorage.removeItem(DICT_KEY);
    const stashedLessons = mergeById(readJsonArray(stashKey(LESSONS_KEY, uid)), JSON.parse(lessons || '[]'));
    const stashedDict = mergeById(readJsonArray(stashKey(DICT_KEY, uid)), JSON.parse(dict || '[]'));
    localStorage.setItem(stashKey(LESSONS_KEY, uid), JSON.stringify(stashedLessons));
    localStorage.setItem(stashKey(DICT_KEY, uid), JSON.stringify(stashedDict));
    return true;
  } catch (e) {
    console.error('No se pudieron apartar los datos locales de la cuenta anterior:', e);
    // Restaurar el espacio de trabajo tal como estaba (cabe, porque ya estaba guardado)
    if (lessons !== null) localStorage.setItem(LESSONS_KEY, lessons);
    if (dict !== null) localStorage.setItem(DICT_KEY, dict);
    return false;
  }
}

// Prepara el espacio de trabajo local para la cuenta `uid`. Devuelve false si no es seguro sincronizar.
function adoptLocalDataFor(uid) {
  const owner = localStorage.getItem(LOCAL_OWNER_KEY);
  if (owner === uid) return true;

  // Los datos de trabajo son de otra cuenta (p. ej. la sesión caducó sin pasar por logout): apartarlos
  if (owner && !stashLocalDataFor(owner)) return false;

  // Lo que queda son datos de invitado (creados sin sesión): se adoptan y se suben a esta cuenta.
  // Se recuperan además los datos apartados de esta misma cuenta en un cierre de sesión anterior.
  const stashedLessons = readJsonArray(stashKey(LESSONS_KEY, uid));
  const stashedDict = readJsonArray(stashKey(DICT_KEY, uid));
  try {
    if (stashedLessons.length > 0) {
      localStorage.setItem(LESSONS_KEY, JSON.stringify(mergeById(stashedLessons, getSavedLessons())));
    }
    if (stashedDict.length > 0) {
      localStorage.setItem(DICT_KEY, JSON.stringify(mergeById(stashedDict, getSavedDictionaryWords())));
    }
    localStorage.removeItem(stashKey(LESSONS_KEY, uid));
    localStorage.removeItem(stashKey(DICT_KEY, uid));
    localStorage.setItem(LOCAL_OWNER_KEY, uid);
    return true;
  } catch (e) {
    console.error('No se pudieron restaurar los datos locales de la cuenta:', e);
    return false;
  }
}

// Al cerrar sesión, los datos de la cuenta se apartan para que no se mezclen con los de otra cuenta
function releaseLocalData() {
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
function reconcileWithCloud(syncSnapshot, localItems, syncedKey, isDuplicate = () => false) {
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

// ==========================================
// MÓDULO DE CADA LECCIÓN
// ==========================================
// Las lecciones guardan `moduleId` (estable) además de `module` (título visible, para mostrar).
// Las lecciones antiguas solo tienen `module`: se resuelven por el título actual o por un alias antiguo.

const KNOWN_MODULE_IDS = new Set(modules.map(m => m.id));

// Títulos con los que se guardaron lecciones en versiones anteriores de la app
const LEGACY_MODULE_TITLES = {
  'Pronunciador y Fonética': 'pronunciador',
  'diccionario': 'diccionario'
};

function getModuleTitle(moduleId) {
  return modules.find(m => m.id === moduleId)?.title || null;
}

function resolveLessonModuleId(lesson) {
  if (!lesson) return null;
  if (KNOWN_MODULE_IDS.has(lesson.moduleId)) return lesson.moduleId;
  const byTitle = modules.find(m => m.title === lesson.module);
  if (byTitle) return byTitle.id;
  return LEGACY_MODULE_TITLES[lesson.module] || null;
}

// Nombre de la carpeta en "Mis Lecciones Guardadas": el título ACTUAL del módulo, para que
// renombrar un módulo no separe sus lecciones antiguas de las nuevas
function lessonFolderName(lesson) {
  const moduleId = resolveLessonModuleId(lesson);
  return (moduleId && getModuleTitle(moduleId)) || lesson.module || 'General';
}

// Reglas de IDs de documento de Firestore (y límites de firestore.rules)
function isValidDocId(id, maxLen) {
  return typeof id === 'string'
    && id.length > 0
    && id.length <= maxLen
    && !id.includes('/')
    && id !== '.' && id !== '..'
    && !/^__.*__$/.test(id);
}

function makeDictionaryId(word) {
  let id = String(word).toLowerCase().replace(/[^a-z0-9àâäéèêëîïôöùûüçñ_-]/gi, '_').substring(0, 150);
  if (!isValidDocId(id, 150)) id = `w_${id}`.substring(0, 150);
  return id;
}

// Comprueba los límites de firestore.rules antes de subir, para no generar escrituras que serán rechazadas
function isLessonUploadable(lesson) {
  return isValidDocId(lesson.id, 100)
    && typeof lesson.title === 'string' && lesson.title.length <= 500
    && typeof lesson.content === 'string' && lesson.content.length <= 200000
    && typeof lesson.module === 'string' && lesson.module.length <= 150
    && (lesson.moduleId === undefined || (typeof lesson.moduleId === 'string' && lesson.moduleId.length > 0 && lesson.moduleId.length <= 50));
}

// Solo se envían los campos que admite firestore.rules (hasOnly): datos antiguos con campos
// extra en localStorage no deben provocar escrituras rechazadas.
function pickDefined(obj, keys) {
  const out = {};
  keys.forEach(k => { if (obj[k] !== undefined) out[k] = obj[k]; });
  return out;
}

function uploadLesson(uid, lesson) {
  if (!isLessonUploadable(lesson)) {
    console.warn(`La lección "${lesson.title}" excede los límites de la nube; se conserva solo en este dispositivo.`);
    return;
  }
  const payload = pickDefined(lesson, ['id', 'title', 'content', 'module', 'moduleId', 'updatedAt']);
  saveLessonToCloud(uid, payload).catch(e => console.error("Error guardando lección en la nube:", e));
}

function uploadDictionaryWord(uid, wordItem) {
  if (!isValidDocId(wordItem.id, 150)) {
    console.warn(`ID de palabra no válido para la nube: ${wordItem.id}`);
    return;
  }
  const payload = pickDefined(wordItem, ['id', 'entrada_original', 'palabra_raiz', 'data', 'isFavorite', 'updatedAt']);
  saveDictionaryWordToCloud(uid, payload).catch(e => console.error("Error guardando palabra en la nube:", e));
}

// Limpia puntuación al inicio y al final de una palabra francesa sin destruir apóstrofes ni guiones internos
function cleanFrenchWord(rawWord) {
  return String(rawWord || '')
    .replace(/^[.,/#!$%^&*;:{}=_`~()?"'«»„“”’‘—–\-¡¿\[\]]+|[.,/#!$%^&*;:{}=_`~()?"'«»„“”’‘—–\-¡¿\[\]]+$/g, '')
    .trim();
}

// Utilidad para extraer y parsear JSON de forma robusta ignorando markdown codeblocks o texto adicional
function cleanAndParseJSON(str) {
  if (typeof str !== 'string') return str;
  let clean = str.trim();
  
  // Remover bloques de código markdown si los hay
  if (clean.startsWith('```')) {
    clean = clean.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  }

  const firstBrace = clean.indexOf('{');
  const lastBrace = clean.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace >= firstBrace) {
    clean = clean.substring(firstBrace, lastBrace + 1);
  }

  return JSON.parse(clean);
}

function setInputPanelCollapsed(collapsed, summary = '') {
  if (!dom.inputPanel) return;
  if (currentModule && (currentModule.id === 'saved_lessons' || currentModule.id === 'pronunciador' || currentModule.id === 'chat')) {
    dom.inputPanel.classList.remove('collapsed');
    if (dom.inputPanelToggle) dom.inputPanelToggle.classList.add('hidden');
    return;
  }

  if (collapsed) {
    dom.inputPanel.classList.add('collapsed');
    if (dom.inputPanelToggle) {
      dom.inputPanelToggle.classList.remove('hidden');
      const icon = dom.btnToggleInputPanel ? dom.btnToggleInputPanel.querySelector('.material-symbols-outlined') : null;
      if (icon) icon.textContent = 'expand_more';
      if (dom.btnToggleInputPanel) dom.btnToggleInputPanel.title = 'Expandir texto original';
    }
    if (summary && dom.inputPanelSummaryText) {
      const cleanSummary = summary.length > 60 ? summary.substring(0, 60) + '...' : summary;
      dom.inputPanelSummaryText.innerHTML = `<span class="summary-label">Texto original:</span> <span class="summary-content">«${escapeHtml(cleanSummary)}»</span>`;
    }
  } else {
    dom.inputPanel.classList.remove('collapsed');
    if (dom.inputPanelToggle) {
      const icon = dom.btnToggleInputPanel ? dom.btnToggleInputPanel.querySelector('.material-symbols-outlined') : null;
      if (icon) icon.textContent = 'expand_less';
      if (dom.btnToggleInputPanel) dom.btnToggleInputPanel.title = 'Contraer texto original';
    }
  }
}

function init() {
  const savedKey = localStorage.getItem('geminiApiKey');
  if (savedKey) {
    dom.apiKeyInput.value = savedKey;
  }
  renderNav();
  selectModule(modules[0].id);
  setupEvents();
  setupAuth();
}

function setupAuth() {
  if (dom.googleLoginBtn) {
    dom.googleLoginBtn.addEventListener('click', async () => {
      try {
        await loginWithGoogle();
      } catch (e) {
        if (e.code === 'auth/unauthorized-domain' || (e.message && e.message.includes('unauthorized-domain'))) {
          const currentHost = window.location.hostname || 'tu dominio/IP actual';
          alert(`Dominio no autorizado en Firebase.\n\nEl dominio actual ("${currentHost}") debe agregarse en Firebase Console:\n\n1. Ve a Firebase Console (https://console.firebase.google.com/project/profrance-497a2/authentication/settings)\n2. Pestaña "Configuración" > "Dominios autorizados".\n3. Haz clic en "Agregar dominio" y escribe: ${currentHost}\n4. Guarda y vuelve a intentar.`);
        } else if (e.code === 'auth/popup-closed-by-user') {
          console.log("Ventana de inicio de sesión cerrada por el usuario.");
        } else {
          alert("Error al iniciar sesión con Google: " + e.message);
        }
      }
    });
  }

  if (dom.googleLogoutBtn) {
    dom.googleLogoutBtn.addEventListener('click', async () => {
      try {
        await logoutUser();
      } catch (e) {
        console.error("Error al cerrar sesión:", e);
      }
    });
  }

  onAuthChange((user) => {
    currentUser = user;
    if (user) {
      if (dom.authLoggedOut) dom.authLoggedOut.classList.add('hidden');
      if (dom.authLoggedIn) dom.authLoggedIn.classList.remove('hidden');
      if (dom.userAvatar) dom.userAvatar.src = user.photoURL || 'icon-192.png';
      if (dom.userName) dom.userName.textContent = user.displayName || user.email || 'Usuario';

      if (dom.cloudSyncStatus) {
        dom.cloudSyncStatus.classList.add('syncing');
        dom.cloudSyncStatus.innerHTML = `
          <span class="material-symbols-outlined sync-icon">sync</span>
          <span class="sync-text">Sincronizando...</span>
        `;
      }

      // Separar los datos locales por cuenta antes de sincronizar (evita mezclar cuentas en un dispositivo compartido)
      if (!adoptLocalDataFor(user.uid)) {
        if (dom.cloudSyncStatus) {
          dom.cloudSyncStatus.classList.remove('syncing');
          dom.cloudSyncStatus.innerHTML = `
            <span class="material-symbols-outlined sync-icon">cloud_off</span>
            <span class="sync-text">Sincronización desactivada</span>
          `;
        }
        alert("No se pudieron separar los datos locales de otra cuenta (almacenamiento lleno). La sincronización queda desactivada en esta sesión para no mezclar datos entre cuentas.");
        return;
      }
      refreshLocalDataViews();

      // 1. Sincronizar en tiempo real las lecciones de la nube (sin perder pendientes ni resucitar borrados)
      if (unsubscribeCloudSync) unsubscribeCloudSync();
      let lessonsUploadDone = false;
      const lessonsSyncedKey = `syncedLessonIds_${user.uid}`;
      unsubscribeCloudSync = subscribeToCloudLessons(user.uid, (syncSnapshot) => {
        const { finalItems, toUpload } = reconcileWithCloud(
          syncSnapshot,
          getSavedLessons(),
          lessonsSyncedKey,
          (cloud, local) => cloud.content === local.content
        );

        // Subir lo nuevo de este dispositivo una vez por sesión, con datos del servidor (no de caché)
        if (!syncSnapshot.fromCache && !lessonsUploadDone) {
          lessonsUploadDone = true;
          toUpload.forEach(lesson => uploadLesson(user.uid, lesson));
        }

        const serialized = JSON.stringify(finalItems);
        if (serialized !== localStorage.getItem(LESSONS_KEY)) {
          localStorage.setItem(LESSONS_KEY, serialized);
          if (currentModule && currentModule.id === 'saved_lessons') {
            renderSavedLessonsView();
          }
        }
      });

      // 2. Sincronizar en tiempo real el vocabulario del diccionario
      if (unsubscribeDictSync) unsubscribeDictSync();
      let dictUploadDone = false;
      const dictSyncedKey = `syncedDictIds_${user.uid}`;
      unsubscribeDictSync = subscribeToCloudDictionary(user.uid, (syncSnapshot) => {
        const { finalItems, toUpload } = reconcileWithCloud(
          syncSnapshot,
          getSavedDictionaryWords(),
          dictSyncedKey
        );

        if (!syncSnapshot.fromCache && !dictUploadDone) {
          dictUploadDone = true;
          toUpload.forEach(word => uploadDictionaryWord(user.uid, word));
        }

        const serialized = JSON.stringify(finalItems);
        if (serialized !== localStorage.getItem(DICT_KEY)) {
          localStorage.setItem(DICT_KEY, serialized);
          if (currentModule && currentModule.id === 'diccionario') {
            renderDictionaryHistorySection(dom.dynamicInputs);
          }
          if (currentDictionaryWord) {
            currentDictionaryWord = finalItems.find(w => w.id === currentDictionaryWord.id) || null;
            updateFavoriteBtnUI();
          }
        }

        if (dom.cloudSyncStatus) {
          dom.cloudSyncStatus.classList.remove('syncing');
          dom.cloudSyncStatus.innerHTML = `
            <span class="material-symbols-outlined sync-icon">cloud_done</span>
            <span class="sync-text">Sincronizado con la nube</span>
          `;
        }
      });

    } else {
      if (dom.authLoggedOut) dom.authLoggedOut.classList.remove('hidden');
      if (dom.authLoggedIn) dom.authLoggedIn.classList.add('hidden');
      if (unsubscribeCloudSync) {
        unsubscribeCloudSync();
        unsubscribeCloudSync = null;
      }
      if (unsubscribeDictSync) {
        unsubscribeDictSync();
        unsubscribeDictSync = null;
      }
      // Apartar los datos de la cuenta que cerró sesión (no quedan visibles ni se suben a otra cuenta)
      releaseLocalData();
      refreshLocalDataViews();
    }
  });
}

// Vuelve a pintar las vistas que muestran datos locales tras cambiar de cuenta
function refreshLocalDataViews() {
  if (currentDictionaryWord && !getSavedDictionaryWords().some(w => w.id === currentDictionaryWord.id)) {
    currentDictionaryWord = null;
    updateFavoriteBtnUI();
  }
  if (currentModule && currentModule.id === 'saved_lessons') {
    renderSavedLessonsView();
  } else if (currentModule && currentModule.id === 'diccionario') {
    renderDictionaryHistorySection(dom.dynamicInputs);
  }
}

function renderNav() {
  dom.nav.innerHTML = '';
  modules.forEach(mod => {
    const btn = document.createElement('button');
    btn.className = 'nav-item';
    if (mod.icon) {
      btn.innerHTML = `<span class="material-symbols-outlined nav-icon">${mod.icon}</span><span>${mod.title}</span>`;
    } else {
      btn.textContent = mod.title;
    }
    btn.dataset.id = mod.id;
    btn.addEventListener('click', () => selectModule(mod.id));
    dom.nav.appendChild(btn);
  });
}

function openSidebar() {
  if (dom.sidebar) dom.sidebar.classList.add('open');
  if (dom.sidebarBackdrop) {
    dom.sidebarBackdrop.classList.add('visible');
    dom.sidebarBackdrop.setAttribute('aria-hidden', 'false');
  }
}

function closeSidebar() {
  if (dom.sidebar) dom.sidebar.classList.remove('open');
  if (dom.sidebarBackdrop) {
    dom.sidebarBackdrop.classList.remove('visible');
    dom.sidebarBackdrop.setAttribute('aria-hidden', 'true');
  }
}

function selectModule(id) {
  currentModule = modules.find(m => m.id === id);
  
  // Update Nav
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.id === id);
  });

  // Update Header
  if (currentModule.icon) {
    dom.title.innerHTML = `<span class="material-symbols-outlined header-icon">${currentModule.icon}</span><span>${currentModule.title}</span>`;
  } else {
    dom.title.textContent = currentModule.title;
  }
  dom.desc.textContent = currentModule.description;

  // Reset output
  dom.outputContent.innerHTML = '<p class="placeholder-text">La respuesta aparecerá aquí...</p>';
  dom.saveBtn.classList.add('hidden');
  dom.copyBtn.classList.add('hidden');
  if (dom.exportHtmlBtn) dom.exportHtmlBtn.classList.add('hidden');
  if (dom.favoriteBtn) dom.favoriteBtn.classList.add('hidden');
  currentDictionaryWord = null;
  currentLoadedLesson = null;
  setInputPanelCollapsed(false);
  if (dom.inputPanelToggle) dom.inputPanelToggle.classList.add('hidden');
  currentResponseText = '';
  chatHistory = [];
  chatSessionId++;
  cancelActiveRequest();

  // Render Inputs
  renderInputs(currentModule.inputs);
  
  if(window.innerWidth <= 768) {
      closeSidebar();
  }
}

function renderInputs(inputs) {
  dom.dynamicInputs.innerHTML = '';
  
  if (currentModule.id === 'saved_lessons') {
      dom.submitBtn.classList.add('hidden');
      if (dom.outputPanel) dom.outputPanel.style.display = '';
      if (dom.inputPanel) { dom.inputPanel.style.flex = ''; dom.inputPanel.style.maxWidth = ''; dom.inputPanel.style.margin = ''; }
      renderSavedLessonsView();
      return;
  }
  
  if (currentModule.id === 'pronunciador') {
      dom.submitBtn.classList.add('hidden');
      if (dom.outputPanel) dom.outputPanel.style.display = 'none';
      if (dom.inputPanel) {
          dom.inputPanel.style.flex = '1';
          dom.inputPanel.style.maxWidth = '640px';
          dom.inputPanel.style.margin = '0 auto';
      }
      renderPronunciadorView();
      return;
  }
  
  if (dom.outputPanel) dom.outputPanel.style.display = '';
  if (dom.inputPanel) { dom.inputPanel.style.flex = ''; dom.inputPanel.style.maxWidth = ''; dom.inputPanel.style.margin = ''; }
  dom.submitBtn.classList.remove('hidden');
  
  inputs.forEach(input => {
    const group = document.createElement('div');
    group.className = 'input-group';
    
    const label = document.createElement('label');
    label.htmlFor = input.id;
    label.textContent = input.label;
    group.appendChild(label);
    
    let el;
    let wrapper = null;
    let clearBtn = null;
    
    if (input.type === 'textarea' || input.type === 'text') {
      wrapper = document.createElement('div');
      wrapper.className = 'input-wrapper';
      
      if (input.type === 'textarea') {
        el = document.createElement('textarea');
        el.placeholder = input.placeholder || '';
        el.addEventListener('input', function() {
          this.style.height = 'auto';
          this.style.height = Math.min(this.scrollHeight, 260) + 'px';
        });
      } else {
        el = document.createElement('input');
        el.type = 'text';
        el.placeholder = input.placeholder || '';
        if (input.datalist && Array.isArray(input.datalist)) {
          const dlId = input.id + '-datalist';
          el.setAttribute('list', dlId);
          const dl = document.createElement('datalist');
          dl.id = dlId;
          input.datalist.forEach(item => {
            const opt = document.createElement('option');
            opt.value = item;
            dl.appendChild(opt);
          });
          wrapper.appendChild(dl);
        }
      }
      
      el.id = input.id;
      el.name = input.id;
      el.required = true;
      
      // Crear botón "x" de limpieza
      clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'clear-input-btn hidden';
      clearBtn.title = 'Borrar texto';
      clearBtn.innerHTML = '<span class="material-symbols-outlined">close</span>';
      
      // Mostrar/ocultar botón según el contenido
      el.addEventListener('input', function() {
        if (this.value.trim() !== '') {
          clearBtn.classList.remove('hidden');
        } else {
          clearBtn.classList.add('hidden');
        }
      });
      
      // Acción al hacer clic en el botón de borrar
      clearBtn.addEventListener('click', function() {
        el.value = '';
        if (input.type === 'textarea') {
          el.style.height = 'auto';
        }
        clearBtn.classList.add('hidden');
        el.focus();
      });
      
      wrapper.appendChild(el);
      wrapper.appendChild(clearBtn);
    } else if (input.type === 'select') {
      el = document.createElement('select');
      input.options.forEach(opt => {
        const option = document.createElement('option');
        option.value = opt;
        option.textContent = opt;
        el.appendChild(option);
      });
      el.id = input.id;
      el.name = input.id;
      el.required = true;
    } else {
      el = document.createElement('input');
      el.type = input.type;
      el.placeholder = input.placeholder || '';
      el.id = input.id;
      el.name = input.id;
      el.required = true;
    }
    
    if (wrapper) {
      group.appendChild(wrapper);
    } else {
      group.appendChild(el);
    }
    
    dom.dynamicInputs.appendChild(group);
  });

  // Si estamos en el módulo Diccionario, añadir sección de historial de búsquedas sincronizadas
  if (currentModule.id === 'diccionario') {
    renderDictionaryHistorySection(dom.dynamicInputs);
  }
}

function setupEvents() {
  dom.form.addEventListener('submit', async (e) => {
    e.preventDefault();

    // Evitar envíos dobles (Ctrl+Enter usa requestSubmit(), que ignora el botón deshabilitado)
    if (requestInFlight) return;

    const formData = new FormData(dom.form);
    const data = Object.fromEntries(formData.entries());
    
    const apiKey = dom.apiKeyInput.value.trim();
    if (!apiKey) {
      dom.apiKeyInput.focus();
      dom.apiKeyInput.style.borderColor = 'var(--md-sys-color-error)';
      dom.outputContent.innerHTML = `<div style="color: var(--md-sys-color-on-error-container); font-weight: 500; padding: 1.2rem; background: var(--md-sys-color-error-container); border-radius: 16px; display: flex; align-items: center; gap: 0.6rem;">
        <span class="material-symbols-outlined" style="font-size: 1.5rem;">key</span>
        <span>Por favor, ingresa tu <strong>Gemini API Key</strong> en la barra lateral izquierda para traducir.</span>
      </div>`;
      setTimeout(() => { dom.apiKeyInput.style.borderColor = ''; }, 3000);
      return;
    }
    // Guardar la key al usarla
    localStorage.setItem('geminiApiKey', apiKey);

    // El módulo y la petición se fijan al inicio: si el usuario cambia de módulo mientras se espera,
    // isCurrent() pasa a ser false y el resultado se descarta.
    const module = currentModule;
    const requestId = ++activeRequestId;
    const isCurrent = () => requestId === activeRequestId;
    requestInFlight = true;
    setLoading(true);

    try {
      // --- LÓGICA DE GROUNDING (CEFR) solo para módulos que lo usan ---
      if (data.input_nivel && ['chat', 'lectura', 'dialogo'].includes(module.id)) {
          try {
              const levelFileUrl = `./data/levels/Niveau_${data.input_nivel}.md`;
              const response = await fetch(levelFileUrl);
              if (response.ok) {
                  data.level_context = await response.text();
              } else {
                  console.warn(`No se pudo cargar el archivo de nivel: ${levelFileUrl}`);
              }
          } catch (e) {
              console.error("Error al cargar el archivo de nivel:", e);
          }
          if (!isCurrent()) return;
      }
      // ----------------------------------

      if (module.id === 'chat') {
          chatHistory = [];
          currentChatLevel = data.input_nivel;
          currentChatTopic = data.input_tema;
          // Invalida los mensajes en curso del chat anterior (ver sendChatMessage)
          chatSessionId++;
          
          try {
              const prompt = module.generatePrompt(data);
              const greeting = await generateContent(apiKey, prompt);
              if (!isCurrent()) return;
              
              chatHistory.push({ role: 'AI', text: greeting });
              renderChatInterface(apiKey);
          } catch (error) {
              if (!isCurrent()) return;
              dom.outputContent.innerHTML = `<div class="error-message">Error: ${escapeHtml(error.message)}</div>`;
          }
          return;
      }
      
      const prompt = module.generatePrompt(data);
      
      // Auto-generar título basado en el input más relevante del módulo
      const verboTitle = data.input_verbo
        ? `${data.input_verbo}${data.input_tiempo ? ` — ${data.input_tiempo}` : ''}`
        : '';
      const rawTitle = verboTitle || data.input_palabra || data.input_tema || data.input_lista || data.input_frases || data.input_regla || data.input_estudio || data.input_texto || module.title;
      const lessonTitle = (rawTitle.length > 35 && rawTitle !== module.title)
        ? rawTitle.substring(0, 35) + '...'
        : rawTitle;
      
      await executePrompt(apiKey, prompt, module, isCurrent, lessonTitle);
    } finally {
      if (isCurrent()) {
        requestInFlight = false;
        setLoading(false);
      }
    }
  });
  
  // Mobile Menu & Backdrop
  dom.mobileMenuBtn.addEventListener('click', openSidebar);
  dom.closeSidebarBtn.addEventListener('click', closeSidebar);
  if (dom.sidebarBackdrop) {
      dom.sidebarBackdrop.addEventListener('click', closeSidebar);
  }
  document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && dom.sidebar && dom.sidebar.classList.contains('open')) {
          closeSidebar();
      }
  });
  
  // Save Lesson
  dom.saveBtn.addEventListener('click', saveCurrentLesson);

  // Favorite Button
  if (dom.favoriteBtn) {
    dom.favoriteBtn.addEventListener('click', toggleCurrentFavorite);
  }
  
  // Copy to clipboard
  dom.copyBtn.addEventListener('click', copyToClipboard);

  // Export to interactive HTML
  if (dom.exportHtmlBtn) {
    dom.exportHtmlBtn.addEventListener('click', exportToInteractiveHTML);
  }

  // Export / Import
  dom.exportBtn.addEventListener('click', exportLessons);
  dom.importBtn.addEventListener('click', () => dom.importFile.click());
  dom.importFile.addEventListener('change', importLessons);

  // Control de velocidad de audio 🐢/🐇
  const speedButtons = document.querySelectorAll('.btn-speed');
  speedButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      speedButtons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentAudioRate = parseFloat(btn.dataset.rate) || 0.9;
    });
  });

  // Toggle de la tarjeta de entrada colapsable
  if (dom.inputPanelToggle) {
    dom.inputPanelToggle.addEventListener('click', () => {
      const isCollapsed = dom.inputPanel.classList.contains('collapsed');
      setInputPanelCollapsed(!isCollapsed);
    });
  }

  // Atajo de teclado Ctrl+Enter / Cmd+Enter para enviar
  dom.form.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      dom.form.requestSubmit();
    }
  });
}

// `module` e `isCurrent` vienen del envío del formulario: el estado global (módulo actual,
// texto de respuesta, título) solo se modifica si la petición sigue vigente al llegar la respuesta.
async function executePrompt(apiKey, prompt, module, isCurrent, lessonTitle) {
  try {
    const responseText = await generateContent(apiKey, prompt, { responseMimeType: module.responseMimeType });
    if (!isCurrent()) return;

    currentResponseText = responseText;
    currentLessonTitle = lessonTitle;
    currentLoadedLesson = null;
    
    if (module.id === 'diccionario') {
      try {
        const data = cleanAndParseJSON(responseText);
        currentResponseText = JSON.stringify(data, null, 2);

        // Guardar automáticamente la palabra en el diccionario local y en la nube
        currentDictionaryWord = saveDictionaryWord(data);
        updateFavoriteBtnUI();
        renderDictionaryHistorySection(dom.dynamicInputs);

        const rawHtml = processFrenchText(renderDiccionarioHTML(data));
        dom.outputContent.innerHTML = sanitizeHtml(rawHtml);
      } catch (e) {
        dom.outputContent.innerHTML = `<div class="error-message">Error parseando respuesta: ${escapeHtml(e.message)}</div>`;
      }
    } else if (module.id === 'lectura' || module.id === 'dialogo' || module.id === 'analizador') {
      dom.outputContent.innerHTML = renderLecturaLayout(responseText, module.id);
    } else {
      const html = processFrenchText(marked.parse(preprocessMarkdown(responseText)));
      dom.outputContent.innerHTML = sanitizeHtml(html);
    }

    // Activar botones
    dom.saveBtn.classList.remove('hidden');
    dom.copyBtn.classList.remove('hidden');
    if (dom.exportHtmlBtn) dom.exportHtmlBtn.classList.remove('hidden');

    // Contraer automáticamente la tarjeta de entrada para maximizar el espacio vertical
    const inputEl = dom.dynamicInputs.querySelector('textarea, input[type="text"]');
    const userText = inputEl ? inputEl.value.trim() : '';
    setInputPanelCollapsed(true, userText);

  } catch (error) {
    if (!isCurrent()) return;
    const errorMsg = error?.message || 'Error desconocido';
    let modelsInfoHtml = '';

    // Si ningún modelo existe para esta API Key (404), listar los disponibles para ayudar al usuario
    if (error?.status === 404) {
        try {
            const listRes = await geminiFetch(apiKey, 'models', {}, 15000);
            const listData = await listRes.json();

            if (listData.models) {
                const availableModels = listData.models
                  .filter(m => m.supportedGenerationMethods && m.supportedGenerationMethods.includes('generateContent'))
                  .map(m => m.name.replace('models/', ''))
                  .join(', ');

                if (availableModels) {
                    modelsInfoHtml = `<br><br><strong>Modelos disponibles para tu API Key:</strong><br>${escapeHtml(availableModels)}`;
                }
            }
        } catch(e) {
            console.error("Error fetching models:", e);
        }
        if (!isCurrent()) return;
    }

    dom.outputContent.innerHTML = `<div style="color: var(--error-text);"><strong>Error:</strong> ${escapeHtml(errorMsg)}${modelsInfoHtml}</div>`;
  }
}

function setLoading(isLoading) {
  if (isLoading) {
    dom.loading.classList.remove('hidden');
    dom.outputContent.classList.add('hidden');
    dom.submitBtn.disabled = true;
  } else {
    dom.loading.classList.add('hidden');
    dom.outputContent.classList.remove('hidden');
    dom.submitBtn.disabled = false;
  }
}

// ==========================================
// GESTIÓN DEL DICCIONARIO Y HISTORIAL
// ==========================================

function getSavedDictionaryWords() {
  try {
    const saved = localStorage.getItem(DICT_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error("Error leyendo savedDictionaryWords de localStorage:", e);
    return [];
  }
}

function setSavedDictionaryWords(words) {
  localStorage.setItem(DICT_KEY, JSON.stringify(words));
}

function saveDictionaryWord(dictData, isFavorite = false) {
  if (!dictData) return null;
  let parsed = dictData;
  if (typeof dictData === 'string') {
    try {
      parsed = cleanAndParseJSON(dictData);
    } catch (e) {
      console.error("No se pudo parsear dictData string:", e);
      return null;
    }
  }

  const rawWord = cleanDictText(parsed?.entrada_original) || cleanDictText(parsed?.palabra_raiz);
  const word = rawWord.toLowerCase();
  if (!word) return null;

  const id = makeDictionaryId(word);
  const words = getSavedDictionaryWords();
  const existingIdx = words.findIndex(w => w.id === id || (w.entrada_original && cleanDictText(w.entrada_original).toLowerCase() === word));

  const wordItem = {
    id: id,
    entrada_original: rawWord,
    palabra_raiz: cleanDictText(parsed?.palabra_raiz) || word,
    data: parsed,
    isFavorite: existingIdx >= 0 ? Boolean(words[existingIdx].isFavorite) : Boolean(isFavorite),
    updatedAt: new Date().toISOString()
  };

  if (existingIdx >= 0) {
    words[existingIdx] = wordItem;
  } else {
    words.unshift(wordItem);
  }

  setSavedDictionaryWords(words);

  // El id se marca como sincronizado solo cuando el servidor confirma la escritura (ver reconcileWithCloud)
  if (currentUser) {
    uploadDictionaryWord(currentUser.uid, wordItem);
  }

  return wordItem;
}

function deleteDictionaryWord(wordId) {
  let words = getSavedDictionaryWords();
  words = words.filter(w => w.id !== wordId);
  setSavedDictionaryWords(words);

  if (currentUser) {
    const dictSyncedKey = `syncedDictIds_${currentUser.uid}`;
    const synced = getSyncedIds(dictSyncedKey);
    synced.delete(wordId);
    setSyncedIds(dictSyncedKey, synced);
    deleteDictionaryWordFromCloud(currentUser.uid, wordId).catch(e => {
      console.error("Error eliminando palabra de Firestore:", e);
    });
  }

  if (currentDictionaryWord && currentDictionaryWord.id === wordId) {
    currentDictionaryWord = null;
    updateFavoriteBtnUI();
  }

  if (currentModule && currentModule.id === 'diccionario') {
    renderDictionaryHistorySection(dom.dynamicInputs);
  }
}

function toggleDictionaryFavorite(wordId, newStatus) {
  const words = getSavedDictionaryWords();
  const item = words.find(w => w.id === wordId);
  if (item) {
    item.isFavorite = typeof newStatus === 'boolean' ? newStatus : !item.isFavorite;
    item.updatedAt = new Date().toISOString();
    setSavedDictionaryWords(words);

    // Se escribe el documento completo: funciona aunque aún no exista en la nube
    if (currentUser) {
      uploadDictionaryWord(currentUser.uid, item);
    }
  }
}

function updateFavoriteBtnUI() {
  if (!dom.favoriteBtn) return;
  const canShowFavorite = currentModule && (currentModule.id === 'diccionario' || currentModule.id === 'saved_lessons') && currentDictionaryWord;
  if (canShowFavorite) {
    dom.favoriteBtn.classList.remove('hidden');
    const isFav = Boolean(currentDictionaryWord.isFavorite);
    dom.favoriteBtn.classList.toggle('active', isFav);
    dom.favoriteBtn.title = isFav ? "Quitar de favoritos" : "Marcar como favorito";
    const icon = dom.favoriteBtn.querySelector('.material-symbols-outlined');
    if (icon) {
      icon.textContent = isFav ? 'star' : 'star_border';
    }
  } else {
    dom.favoriteBtn.classList.add('hidden');
  }
}

function toggleCurrentFavorite() {
  if (currentDictionaryWord) {
    const newStatus = !currentDictionaryWord.isFavorite;
    currentDictionaryWord.isFavorite = newStatus;
    const words = getSavedDictionaryWords();
    if (!words.some(w => w.id === currentDictionaryWord.id) && currentDictionaryWord.data) {
      currentDictionaryWord = saveDictionaryWord(currentDictionaryWord.data, newStatus) || currentDictionaryWord;
    } else {
      toggleDictionaryFavorite(currentDictionaryWord.id, newStatus);
    }
    updateFavoriteBtnUI();
    if (currentModule && currentModule.id === 'diccionario') {
      renderDictionaryHistorySection(dom.dynamicInputs);
    }
  }
}

function renderDictionaryHistorySection(container) {
  const existing = container.querySelector('.dict-history-container');
  if (existing) existing.remove();

  const words = getSavedDictionaryWords();
  if (!words || words.length === 0) return;

  const historyDiv = document.createElement('div');
  historyDiv.className = 'dict-history-container';

  const headerDiv = document.createElement('div');
  headerDiv.className = 'dict-history-header';
  headerDiv.innerHTML = `
    <span class="dict-history-title">
      <span class="material-symbols-outlined">history</span> Búsquedas recientes
    </span>
  `;
  historyDiv.appendChild(headerDiv);

  const chipsDiv = document.createElement('div');
  chipsDiv.className = 'dict-history-chips';

  words.forEach(item => {
    const label = item.entrada_original || item.palabra_raiz;
    const chip = document.createElement('div');
    chip.className = `dict-chip ${item.isFavorite ? 'favorite' : ''}`;

    // Dos botones reales: se puede llegar a ambos con el teclado (Tab) y activarlos con Enter
    chip.innerHTML = `
      <button type="button" class="dict-chip-open" title="${escapeHtml(`Ver detalles de: ${label}`)}">
        <span class="material-symbols-outlined dict-chip-star">${item.isFavorite ? 'star' : 'bookmark_border'}</span>
        <span>${escapeHtml(label)}</span>
      </button>
      <button type="button" class="material-symbols-outlined dict-chip-delete" title="Eliminar del historial"
        aria-label="${escapeHtml(`Eliminar ${label} del historial`)}">close</button>
    `;

    chip.querySelector('.dict-chip-open').addEventListener('click', () => displaySavedDictionaryWord(item));
    chip.querySelector('.dict-chip-delete').addEventListener('click', () => deleteDictionaryWord(item.id));

    chipsDiv.appendChild(chip);
  });

  historyDiv.appendChild(chipsDiv);
  container.appendChild(historyDiv);
}

function displaySavedDictionaryWord(item) {
  currentDictionaryWord = item;
  currentResponseText = JSON.stringify(item.data, null, 2);
  currentLessonTitle = item.entrada_original || item.palabra_raiz;

  const inputEl = dom.dynamicInputs.querySelector('#input_palabra');
  if (inputEl) {
    inputEl.value = item.entrada_original || item.palabra_raiz;
    const clearBtn = inputEl.parentElement ? inputEl.parentElement.querySelector('.clear-input-btn') : null;
    if (clearBtn) clearBtn.classList.remove('hidden');
  }

  const rawHtml = processFrenchText(renderDiccionarioHTML(item.data));
  dom.outputContent.innerHTML = sanitizeHtml(rawHtml);

  dom.saveBtn.classList.remove('hidden');
  dom.copyBtn.classList.remove('hidden');
  if (dom.exportHtmlBtn) dom.exportHtmlBtn.classList.remove('hidden');
  updateFavoriteBtnUI();
  setInputPanelCollapsed(true, item.entrada_original || item.palabra_raiz);
}

// ==========================================
// GESTIÓN DE LECCIONES GENERALES
// ==========================================

function getSavedLessons() {
    try {
        const saved = localStorage.getItem(LESSONS_KEY);
        const parsed = saved ? JSON.parse(saved) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        console.error("Error leyendo savedLessons de localStorage:", e);
        return [];
    }
}

function saveCurrentLesson() {
    if(!currentResponseText) return;
    
    const lessons = getSavedLessons();
    // Prevenir duplicados comparando contenido
    if(lessons.some(l => l.content === currentResponseText)) {
        alert("Esta lección ya está guardada.");
        return;
    }

    const newLesson = {
        id: Date.now().toString(),
        title: currentLessonTitle,
        content: currentResponseText,
        module: currentModule.title,
        moduleId: currentModule.id
    };

    lessons.push(newLesson);
    localStorage.setItem(LESSONS_KEY, JSON.stringify(lessons));
    
    // El id se marca como sincronizado solo cuando el servidor confirma la escritura (ver reconcileWithCloud)
    if (currentUser) {
        uploadLesson(currentUser.uid, newLesson);
    }
    
    if(currentModule.id === 'saved_lessons') renderSavedLessonsView();
    
    // Feedback visual en el botón
    showButtonFeedback(dom.saveBtn);
}

function renderSavedLessonsView(selectedModuleFilter = null) {
    const lessons = getSavedLessons();
    dom.dynamicInputs.innerHTML = '';
    
    if (lessons.length === 0) {
        dom.dynamicInputs.innerHTML = '<p class="placeholder-text">Aún no hay lecciones guardadas.</p>';
        return;
    }
    
    if (!selectedModuleFilter) {
        // --- VISTA DE CARPETAS ---
        const modulesWithLessons = [...new Set(lessons.map(lessonFolderName))];
        
        modulesWithLessons.forEach(modName => {
            const count = lessons.filter(l => lessonFolderName(l) === modName).length;
            
            const folder = document.createElement('div');
            folder.className = 'saved-folder';
            makeKeyboardButton(folder);
            
            folder.innerHTML = `
                <div class="saved-folder-info">
                    <span class="material-symbols-outlined saved-folder-icon">folder</span>
                    <strong>${escapeHtml(modName)}</strong>
                </div>
                <span class="saved-folder-count">${count} guardadas</span>
            `;
            
            folder.addEventListener('click', () => renderSavedLessonsView(modName));
            dom.dynamicInputs.appendChild(folder);
        });
    } else {
        // --- VISTA DE LECCIONES DEL MÓDULO ---
        const backBtn = document.createElement('button');
        backBtn.className = 'saved-back-btn';
        backBtn.innerHTML = '<span class="material-symbols-outlined">arrow_back</span> Volver a Carpetas';
        backBtn.addEventListener('click', () => renderSavedLessonsView(null));
        dom.dynamicInputs.appendChild(backBtn);
        
        const filtered = lessons.filter(l => lessonFolderName(l) === selectedModuleFilter);
        
        filtered.forEach(lesson => {
            const card = document.createElement('div');
            card.className = 'saved-card';
            makeKeyboardButton(card);
            
            const info = document.createElement('div');
            const parsedDate = parseInt(lesson.id, 10);
            const dateLabel = Number.isFinite(parsedDate) ? new Date(parsedDate).toLocaleDateString() : '';
            info.innerHTML = `<strong>${escapeHtml(lesson.title)}</strong><br><small style="color: var(--text-secondary)">${escapeHtml(dateLabel)}</small>`;
            
            const delBtn = document.createElement('button');
            delBtn.className = 'saved-delete-btn';
            delBtn.innerHTML = '<span class="material-symbols-outlined">delete</span>';
            delBtn.title = "Eliminar lección";
            
            delBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                deleteLesson(lesson.id, selectedModuleFilter);
            });
            
            card.addEventListener('click', () => loadLesson(lesson));
            
            card.appendChild(info);
            card.appendChild(delBtn);
            dom.dynamicInputs.appendChild(card);
        });
    }
}

function loadLesson(lesson) {
    currentResponseText = lesson.content;
    currentLessonTitle = lesson.title || lessonFolderName(lesson) || 'Lección guardada';
    currentLoadedLesson = lesson;
    currentDictionaryWord = null;
    updateFavoriteBtnUI();
    
    const moduleId = resolveLessonModuleId(lesson);
    // Si no se conoce el módulo, se reconoce el diccionario por la forma de su JSON
    const isDict = moduleId === 'diccionario'
      || (!moduleId && lesson.content && lesson.content.trim().startsWith('{') && lesson.content.includes('"palabra_raiz"'));

    if (isDict) {
      try {
        const dictData = cleanAndParseJSON(lesson.content);
        const rawHtml = processFrenchText(renderDiccionarioHTML(dictData));
        dom.outputContent.innerHTML = sanitizeHtml(rawHtml);
        
        const words = getSavedDictionaryWords();
        const found = words.find(w => w.id === lesson.id || (w.entrada_original && w.entrada_original.toLowerCase() === (dictData.entrada_original || '').toLowerCase()));
        currentDictionaryWord = found || {
          id: lesson.id,
          entrada_original: dictData.entrada_original || dictData.palabra_raiz,
          palabra_raiz: dictData.palabra_raiz,
          data: dictData,
          isFavorite: false
        };
        updateFavoriteBtnUI();
      } catch (e) {
        console.error("Error al cargar lección de diccionario:", e, lesson.content);
        dom.outputContent.innerHTML = `<div class="error-message">Error cargando palabra: ${escapeHtml(e.message)}</div>`;
      }
    } else if (moduleId === 'lectura' || moduleId === 'dialogo' || moduleId === 'analizador') {
      dom.outputContent.innerHTML = renderLecturaLayout(lesson.content, moduleId);
    } else if (moduleId === 'pronunciador') {
      selectModule('pronunciador');
      const cleanText = lesson.content.replace(/<[^>]*>/g, '').trim();
      renderPronunciadorView(cleanText);
      return;
    } else {
      const html = marked.parse(preprocessMarkdown(lesson.content));
      dom.outputContent.innerHTML = sanitizeHtml(processFrenchText(html));
    }
    
    dom.saveBtn.classList.add('hidden'); // Ya está guardada
    dom.copyBtn.classList.remove('hidden'); // Permitir copiar lecciones cargadas
    if (dom.exportHtmlBtn) dom.exportHtmlBtn.classList.remove('hidden');
    
    if(window.innerWidth <= 768) {
        closeSidebar();
    }
}

function deleteLesson(id, selectedModuleFilter) {
    if(!confirm("¿Seguro que quieres borrar esta lección?")) return;
    let lessons = getSavedLessons();
    lessons = lessons.filter(l => l.id !== id);
    localStorage.setItem(LESSONS_KEY, JSON.stringify(lessons));
    
    if (currentUser) {
        const lessonsSyncedKey = `syncedLessonIds_${currentUser.uid}`;
        const synced = getSyncedIds(lessonsSyncedKey);
        synced.delete(id);
        setSyncedIds(lessonsSyncedKey, synced);
        deleteLessonFromCloud(currentUser.uid, id).catch(e => console.error("Error al eliminar de la nube:", e));
    }
    
    renderSavedLessonsView(selectedModuleFilter);
}

async function copyToClipboard() {
    if (!currentResponseText) return;
    
    let textToCopy = currentResponseText;
    const isTraductor = (currentModule && currentModule.id === 'traductor') || resolveLessonModuleId(currentLoadedLesson) === 'traductor';
    
    if (isTraductor) {
        const parts = currentResponseText.split('###');
        const traduccionPart = parts.find(p => p.toLowerCase().includes('traducción') || p.toLowerCase().includes('traduccion'));
        if (traduccionPart) {
            let cleanText = traduccionPart.replace(/<span[^>]*>.*?<\/span> Traducción/i, '').trim();
            cleanText = cleanText.replace(/<span class="fr-click">/gi, '').replace(/<\/span>/gi, '').trim();
            textToCopy = cleanText;
        }
    } else {
        textToCopy = textToCopy.replace(/<span class="fr-click">/gi, '').replace(/<\/span>/gi, '');
    }

    try {
        await navigator.clipboard.writeText(textToCopy);
        showButtonFeedback(dom.copyBtn);
    } catch(err) {
        alert("No se pudo copiar: " + err);
    }
}

// --- EXPORTAR A HTML INTERACTIVO CON AUDIO (UNIVERSAL PARA TODAS LAS SECCIONES) ---
function exportDirectHTML(lessonTitle, moduleTitle, contentHtml, triggerBtn = null) {
    const exportDate = new Date().toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' });
    const safeContentHtml = sanitizeHtml(contentHtml, ['type']).replace(/<\/script/gi, '<\\/script');

    const fullHtml = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(lessonTitle)} - Profesor de Francés IA</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200" />
  <style>
    :root {
      --md-sys-color-primary: #65558F;
      --md-sys-color-on-primary: #FFFFFF;
      --md-sys-color-primary-container: #EADDFF;
      --md-sys-color-on-primary-container: #21005E;
      --md-sys-color-background: #FEF7FF;
      --md-sys-color-surface: #FFFFFF;
      --md-sys-color-surface-container-low: #F7F2FA;
      --md-sys-color-surface-container: #F3EDF7;
      --md-sys-color-surface-container-high: #ECE6F0;
      --md-sys-color-outline-variant: #CAC4D0;
      --text-primary: #1D1B20;
      --text-secondary: #49454F;
      --font-family: 'Outfit', system-ui, -apple-system, sans-serif;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: var(--font-family);
      background-color: var(--md-sys-color-background);
      color: var(--text-primary);
      line-height: 1.6;
      padding: 1.5rem;
      min-height: 100vh;
    }
    .container {
      max-width: 900px;
      margin: 0 auto;
      background: var(--md-sys-color-surface);
      border-radius: 24px;
      padding: 2.5rem;
      box-shadow: 0 4px 20px rgba(0,0,0,0.06);
      border: 1px solid var(--md-sys-color-outline-variant);
    }
    .header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid var(--md-sys-color-surface-container);
      padding-bottom: 1.25rem;
      margin-bottom: 1.75rem;
      gap: 1rem;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      background: var(--md-sys-color-primary-container);
      color: var(--md-sys-color-on-primary-container);
      padding: 0.35rem 0.85rem;
      border-radius: 9999px;
      font-weight: 600;
      font-size: 0.85rem;
    }
    .title-area h1 {
      font-size: 1.85rem;
      color: var(--text-primary);
      margin-top: 0.4rem;
    }
    .meta-date {
      font-size: 0.85rem;
      color: var(--text-secondary);
    }
    .speed-controls {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      background: var(--md-sys-color-surface-container);
      padding: 0.35rem 0.6rem;
      border-radius: 9999px;
    }
    .speed-label {
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      gap: 0.2rem;
      margin-right: 0.2rem;
    }
    .btn-speed {
      background: transparent;
      border: none;
      border-radius: 50%;
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      color: var(--text-secondary);
      font-size: 0.85rem;
      font-family: inherit;
      transition: all 0.2s;
    }
    .btn-speed:hover { background: rgba(0,0,0,0.06); color: var(--text-primary); }
    .btn-speed.active {
      background: var(--md-sys-color-primary);
      color: #fff;
      font-weight: 600;
    }
    .instruction-banner {
      background: var(--md-sys-color-surface-container);
      border-radius: 12px;
      padding: 0.75rem 1rem;
      font-size: 0.88rem;
      color: var(--text-secondary);
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin-bottom: 1.5rem;
    }
    .fr-word {
      cursor: pointer;
      transition: all 0.2s ease;
      font-weight: 500;
      color: #1D1B20;
      background-color: #fef08a;
      padding: 0.1rem 0.35rem;
      border-radius: 6px;
      display: inline-block;
    }
    .fr-word:hover { background-color: #fde68a; transform: scale(1.04); }
    .fr-word.glosario-highlight { background-color: #e0e7ff; color: #3730a3; }
    .fr-sentence-play {
      cursor: pointer;
      font-size: 1.15rem;
      color: var(--text-secondary);
      margin-left: 0.4rem;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      vertical-align: middle;
      transition: transform 0.15s, color 0.15s;
    }
    .fr-sentence-play:hover { color: var(--md-sys-color-primary); transform: scale(1.2); }
    .quebec-note-title { color: #b45309; font-weight: 700; }
    .hidden { display: none !important; }
    .btn-toggle-trad {
      background: var(--md-sys-color-surface-container);
      border: 1px solid var(--md-sys-color-outline-variant);
      padding: 0.35rem 0.75rem;
      border-radius: 20px;
      cursor: pointer;
      font-family: inherit;
      font-size: 0.85rem;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      margin-top: 0.5rem;
    }
    .btn-toggle-trad:hover { background: var(--md-sys-color-surface-container-high); color: var(--text-primary); }
    .material-symbols-outlined {
      font-family: 'Material Symbols Outlined';
      font-weight: normal;
      font-size: 20px;
      vertical-align: middle;
      display: inline-block;
    }
    /* Markdown typography */
    .markdown-body h1, .markdown-body h2, .markdown-body h3, .markdown-body h4 {
      color: var(--text-primary);
      margin-top: 1.4rem;
      margin-bottom: 0.6rem;
      font-weight: 700;
    }
    .markdown-body h3 {
      font-size: 1.25rem;
      display: flex;
      align-items: center;
      gap: 0.4rem;
      color: var(--md-sys-color-primary);
      border-bottom: 1px solid var(--md-sys-color-surface-container-high);
      padding-bottom: 0.4rem;
    }
    .markdown-body p { margin-bottom: 1rem; font-size: 1.05rem; }
    .markdown-body ul, .markdown-body ol { margin-left: 1.5rem; margin-bottom: 1rem; }
    .markdown-body li { margin-bottom: 0.5rem; font-size: 1.02rem; }
    .markdown-body strong { color: var(--text-primary); font-weight: 600; }
    .markdown-body blockquote {
      border-left: 4px solid var(--md-sys-color-primary);
      padding: 0.6rem 1rem;
      background: var(--md-sys-color-surface-container);
      border-radius: 0 12px 12px 0;
      margin: 1rem 0;
    }
    .markdown-body table {
      width: 100%;
      border-collapse: collapse;
      margin: 1.2rem 0;
      border-radius: 12px;
      overflow: hidden;
    }
    .markdown-body th, .markdown-body td {
      border: 1px solid var(--md-sys-color-outline-variant);
      padding: 0.75rem 1rem;
      text-align: left;
    }
    .markdown-body th {
      background: var(--md-sys-color-surface-container-high);
      font-weight: 600;
    }
    /* Estilos diccionario */
    .diccionario-result { margin-top: 0.5rem; }
    .diccionario-header { border-bottom: 1px solid var(--md-sys-color-outline-variant); padding-bottom: 1rem; margin-bottom: 1.25rem; }
    .diccionario-header h2 { font-size: 2rem; color: var(--text-primary); }
    .dic-section { background: var(--md-sys-color-surface-container-low); border: 1px solid var(--md-sys-color-outline-variant); border-radius: 16px; padding: 1.25rem; margin-bottom: 1rem; }
    .dic-section-title { font-weight: 700; color: var(--md-sys-color-primary); margin-bottom: 0.6rem; display: flex; align-items: center; gap: 0.4rem; }
    /* Lectura y flashcards */
    .lectura-container { display: flex; flex-direction: column; gap: 1.5rem; }
    .lectura-paragraph-group { background: var(--md-sys-color-surface-container); padding: 1.25rem; border-radius: 16px; border: 1px solid var(--md-sys-color-outline-variant); }
    .lectura-fr-p { font-size: 1.15rem; line-height: 1.8; margin-bottom: 0.75rem; }
    .lectura-es-p { font-size: 1rem; color: var(--text-secondary); background: rgba(0,0,0,0.03); padding: 0.75rem; border-radius: 8px; margin-top: 0.5rem; }
    .flashcard { perspective: 1000px; margin: 1rem 0; }
    .flashcard-container { perspective: 1000px; width: 100%; max-width: 520px; height: 300px; margin: 1.5rem auto; }
    .flashcard-container.flashcard-phrase-container { max-width: 520px; height: 260px; }
    .flashcard-inner { position: relative; width: 100%; height: 100%; min-height: 180px; text-align: center; transition: transform 0.6s; transform-style: preserve-3d; cursor: pointer; }
    .flashcard.flipped .flashcard-inner, .flashcard-container.flipped .flashcard-inner { transform: rotateY(180deg); }
    .flashcard-front, .flashcard-back { position: absolute; top: 0; left: 0; width: 100%; height: 100%; backface-visibility: hidden; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; padding: 1.4rem 1.5rem; border-radius: 16px; border: 1px solid var(--md-sys-color-outline-variant); background: var(--md-sys-color-surface-container); text-align: center; overflow-y: auto; overflow-x: hidden; }
    .flashcard-front::before, .flashcard-front::after, .flashcard-back::before, .flashcard-back::after { content: ""; margin: auto; }
    .flashcard-back { transform: rotateY(180deg); background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container); }
    .flashcard-word { font-size: 2.1rem; font-weight: 700; margin-bottom: 0.5rem; color: var(--text-primary); word-break: break-word; }
    .flashcard-phrase-es { font-size: 1.4rem; font-weight: 600; margin-bottom: 0.5rem; color: var(--text-primary); line-height: 1.45; word-break: break-word; }
    .flashcard-phrase { font-size: 1.45rem; font-weight: 700; margin-bottom: 0.5rem; color: var(--text-primary); line-height: 1.45; word-break: break-word; }
    .flashcard-pronunciation { font-size: 1.05rem; color: var(--text-secondary); font-style: italic; margin-bottom: 0.4rem; line-height: 1.3; }
    .flashcard-context { font-size: 0.85rem; color: var(--md-sys-color-primary); font-weight: 600; margin-bottom: 0.4rem; }
    .flashcard-translation { font-size: 1.35rem; font-weight: 600; margin-bottom: 0.7rem; color: var(--text-primary); line-height: 1.35; word-break: break-word; }
    .flashcard-notes { font-size: 0.95rem; color: var(--text-secondary); line-height: 1.35; }
    .flashcard-example { font-size: 0.98rem; color: var(--text-secondary); line-height: 1.5; width: 100%; word-break: break-word; }
    .flashcard-hint { margin-top: 0.85rem; font-size: 0.85rem; color: var(--text-secondary); opacity: 0.6; }
    /* Chat bubbles */
    .chat-container { display: flex; flex-direction: column; gap: 1rem; margin-top: 0.5rem; }
    .chat-messages { display: flex; flex-direction: column; gap: 1rem; }
    .chat-bubble { max-width: 80%; padding: 1rem 1.25rem; border-radius: 18px; font-size: 1.05rem; line-height: 1.6; word-wrap: break-word; }
    .chat-bubble.user { align-self: flex-end; background: var(--md-sys-color-primary); color: #fff; border-bottom-right-radius: 4px; margin-left: auto; }
    .chat-bubble.ai { align-self: flex-start; background: var(--md-sys-color-surface-container); border: 1px solid var(--md-sys-color-outline-variant); border-bottom-left-radius: 4px; color: var(--text-primary); }
    @media (max-width: 600px) {
      body { padding: 0.75rem; }
      .container { padding: 1.25rem; border-radius: 16px; }
      .header { flex-direction: column; align-items: flex-start; }
      .chat-bubble { max-width: 92%; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="title-area">
        <span class="badge"><span class="material-symbols-outlined" style="font-size:16px;">school</span> ${escapeHtml(moduleTitle)}</span>
        <h1>${escapeHtml(lessonTitle)}</h1>
        <div class="meta-date">Generado el ${exportDate} • Profesor de Francés IA</div>
      </div>
      <div class="speed-controls" title="Velocidad del audio">
        <span class="speed-label"><span class="material-symbols-outlined">volume_up</span> Audio:</span>
        <button type="button" class="btn-speed" data-rate="0.7" title="Lento (0.7x)">0.7x</button>
        <button type="button" class="btn-speed active" data-rate="0.9" title="Normal (0.9x)">0.9x</button>
        <button type="button" class="btn-speed" data-rate="1.1" title="Rápido (1.1x)">1.1x</button>
      </div>
    </div>
    
    <div class="instruction-banner">
      <span class="material-symbols-outlined" style="color:var(--md-sys-color-primary);">touch_app</span>
      <span><strong>Audio interactivo:</strong> Haz clic sobre cualquier palabra resaltada en amarillo o sobre los altavoces para escuchar la pronunciación.</span>
    </div>

    <div class="markdown-body">
      ${safeContentHtml}
    </div>
  </div>

  <script>
    let currentAudioRate = 0.9;

    // Expresión con nombre fijo: en la build minificada la función de la app se llama distinto
    const cleanFrenchWord = (${cleanFrenchWord.toString()});

    function speakText(text) {
      if (!window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      
      const playVoice = () => {
        const voices = window.speechSynthesis.getVoices();
        const frVoices = voices.filter(v => v.lang.startsWith('fr'));
        if (frVoices.length > 0) {
          let bestVoice = frVoices.find(v => v.name.includes('Natural') || v.name.includes('Online') || v.name.includes('Google') || v.name.includes('Premium'));
          if (!bestVoice) bestVoice = frVoices.find(v => v.lang.startsWith('fr-CA'));
          if (!bestVoice) bestVoice = frVoices[0];
          utterance.voice = bestVoice;
          utterance.lang = bestVoice.lang;
        } else {
          utterance.lang = 'fr-CA';
        }
        utterance.rate = currentAudioRate;
        window.speechSynthesis.speak(utterance);
      };

      if (window.speechSynthesis.getVoices().length === 0) {
        window.speechSynthesis.onvoiceschanged = () => {
          playVoice();
          window.speechSynthesis.onvoiceschanged = null;
        };
      } else {
        playVoice();
      }
    }

    document.querySelectorAll('.btn-speed').forEach(btn => {
      btn.addEventListener('click', (e) => {
        document.querySelectorAll('.btn-speed').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentAudioRate = parseFloat(btn.dataset.rate) || 0.9;
      });
    });

    document.addEventListener('click', (e) => {
      if (e.target.classList.contains('fr-word')) {
        const word = cleanFrenchWord(e.target.textContent);
        if (word) speakText(word);
        e.stopPropagation();
        return;
      }
      if (e.target.classList.contains('fr-sentence-play')) {
        const parent = e.target.closest('.fr-click');
        if (parent) {
          const clone = parent.cloneNode(true);
          const playIcon = clone.querySelector('.fr-sentence-play');
          if (playIcon) playIcon.remove();
          speakText(clone.innerText.trim());
        }
        e.stopPropagation();
        return;
      }
      if (e.target.classList.contains('fr-click')) {
        speakText(e.target.innerText.trim());
        e.stopPropagation();
        return;
      }
      const toggleBtn = e.target.closest('.btn-toggle-trad');
      if (toggleBtn) {
        const esDiv = toggleBtn.nextElementSibling;
        if (esDiv && esDiv.classList.contains('lectura-es-p')) {
          esDiv.classList.toggle('hidden');
          const isHidden = esDiv.classList.contains('hidden');
          toggleBtn.innerHTML = isHidden
            ? '<span class="material-symbols-outlined">visibility</span> Ver traducción'
            : '<span class="material-symbols-outlined">visibility_off</span> Ocultar traducción';
        }
        e.stopPropagation();
        return;
      }
      const cardInner = e.target.closest('.flashcard-inner');
      if (cardInner) {
        cardInner.parentElement.classList.toggle('flipped');
      }
    });
  </script>
</body>
</html>`;

    const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const downloadAnchor = document.createElement('a');
    downloadAnchor.href = url;
    
    const rawCleanTitle = (lessonTitle || 'leccion')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .substring(0, 40);

    downloadAnchor.download = `${rawCleanTitle || 'leccion'}_${new Date().toISOString().slice(0, 10)}.html`;
    downloadAnchor.click();
    URL.revokeObjectURL(url);

    // Feedback visual
    const btn = triggerBtn || dom.exportHtmlBtn;
    showButtonFeedback(btn);
}

function exportToInteractiveHTML() {
    let contentHtml = '';
    const moduleTitle = (currentModule && currentModule.id === 'saved_lessons' && currentLoadedLesson)
        ? lessonFolderName(currentLoadedLesson)
        : (currentModule ? currentModule.title : 'Lección de Francés');
    let lessonTitle = currentLessonTitle || moduleTitle;

    if (currentModule && currentModule.id === 'chat') {
        const box = document.getElementById('chat-messages-box');
        if (!box || chatHistory.length === 0) {
            alert("Aún no hay mensajes en la conversación para exportar.");
            return;
        }
        contentHtml = `<div class="chat-container"><div class="chat-messages">${box.innerHTML}</div></div>`;
        lessonTitle = `Chat - ${currentChatTopic || 'Conversación'}`;
    } else {
        if (!dom.outputContent || !dom.outputContent.innerHTML || dom.outputContent.querySelector('.placeholder-text')) {
            alert("No hay contenido disponible para exportar.");
            return;
        }
        contentHtml = dom.outputContent.innerHTML;
    }

    exportDirectHTML(lessonTitle, moduleTitle, contentHtml, dom.exportHtmlBtn);
}

// --- EXPORT / IMPORT LOGIC (LECCIONES + DICCIONARIO) ---
function exportLessons() {
    const lessons = getSavedLessons();
    const dictionary = getSavedDictionaryWords();

    if (lessons.length === 0 && dictionary.length === 0) {
        alert("No tienes lecciones ni palabras del diccionario guardadas para exportar.");
        return;
    }

    const payload = {
        version: 2,
        exportedAt: new Date().toISOString(),
        lessons,
        dictionary
    };

    // Patrón moderno: no inserta nada en el DOM
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const downloadAnchor = document.createElement('a');
    downloadAnchor.href = url;
    downloadAnchor.download = `respaldo_frances_quebec_${new Date().toISOString().slice(0,10)}.json`;
    downloadAnchor.click();
    URL.revokeObjectURL(url); // Liberar memoria inmediatamente
}

function importLessons(e) {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = function(evt) {
        try {
            const parsed = JSON.parse(evt.target.result);
            let rawLessons = [];
            let rawDictionary = [];

            // Compatibilidad retroactiva: array plano (v1) u objeto estructurado (v2)
            if (Array.isArray(parsed)) {
                rawLessons = parsed;
            } else if (parsed && typeof parsed === 'object' && (Array.isArray(parsed.lessons) || Array.isArray(parsed.dictionary))) {
                rawLessons = Array.isArray(parsed.lessons) ? parsed.lessons : [];
                rawDictionary = Array.isArray(parsed.dictionary) ? parsed.dictionary : [];
            } else {
                throw new Error("El archivo no contiene un respaldo válido.");
            }
            
            // 1. Validar y fusionar lecciones
            const validImportedLessons = rawLessons
                .filter(item => item && typeof item === 'object' && typeof item.title === 'string' && typeof item.content === 'string' && item.content.trim())
                .map((item, idx) => ({
                    // IDs con "/" u otros valores no válidos romperían la ruta del documento en Firestore
                    id: (typeof item.id === 'string' && isValidDocId(item.id.trim(), 100)) ? item.id.trim() : `${Date.now()}_${idx}`,
                    title: (item.title.trim() || 'Lección importada').substring(0, 500),
                    content: item.content,
                    module: ((typeof item.module === 'string' && item.module.trim()) ? item.module.trim() : 'General').substring(0, 150),
                    // Respaldos antiguos no traen moduleId: se deduce del título
                    moduleId: resolveLessonModuleId(item) || undefined
                }));

            // 2. Validar y fusionar palabras del diccionario
            const validImportedDict = rawDictionary
                .filter(item => item && typeof item === 'object' && item.data && typeof item.data === 'object')
                .map(item => {
                    const rawWord = (typeof item.entrada_original === 'string' && item.entrada_original.trim())
                        ? item.entrada_original.trim()
                        : (typeof item.palabra_raiz === 'string' && item.palabra_raiz.trim() ? item.palabra_raiz.trim() : '');
                    const wordLower = rawWord.toLowerCase();
                    if (!wordLower) return null;
                    const id = (typeof item.id === 'string' && isValidDocId(item.id.trim(), 150))
                        ? item.id.trim()
                        : makeDictionaryId(wordLower);
                    return {
                        id,
                        entrada_original: rawWord,
                        palabra_raiz: (typeof item.palabra_raiz === 'string' && item.palabra_raiz.trim()) ? item.palabra_raiz.trim() : wordLower,
                        data: item.data,
                        isFavorite: Boolean(item.isFavorite),
                        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString()
                    };
                })
                .filter(Boolean);

            if ((rawLessons.length > 0 || rawDictionary.length > 0) && validImportedLessons.length === 0 && validImportedDict.length === 0) {
                throw new Error("El formato de los datos no es compatible.");
            }
            
            const existingLessons = getSavedLessons();
            const mergedLessons = [...existingLessons];
            const newlyAddedLessons = [];
            validImportedLessons.forEach(imp => {
                if (!mergedLessons.some(ext => ext.id === imp.id || ext.content === imp.content)) {
                    mergedLessons.push(imp);
                    newlyAddedLessons.push(imp);
                }
            });
            if (newlyAddedLessons.length > 0) {
                localStorage.setItem(LESSONS_KEY, JSON.stringify(mergedLessons));
            }

            const existingDict = getSavedDictionaryWords();
            const mergedDict = [...existingDict];
            const newlyAddedDict = [];
            validImportedDict.forEach(impW => {
                if (!mergedDict.some(ext => ext.id === impW.id)) {
                    mergedDict.push(impW);
                    newlyAddedDict.push(impW);
                }
            });
            if (newlyAddedDict.length > 0) {
                setSavedDictionaryWords(mergedDict);
            }

            // Sincronizar los nuevos datos importados con Firebase si el usuario inició sesión
            if (currentUser) {
                newlyAddedLessons.forEach(lesson => uploadLesson(currentUser.uid, lesson));
                newlyAddedDict.forEach(wordItem => uploadDictionaryWord(currentUser.uid, wordItem));
            }

            alert(`¡Importación exitosa! Se añadieron ${newlyAddedLessons.length} lecciones y ${newlyAddedDict.length} palabras del diccionario.`);
            
            if (currentModule && currentModule.id === 'saved_lessons') {
                renderSavedLessonsView();
            } else if (currentModule && currentModule.id === 'diccionario') {
                renderDictionaryHistorySection(dom.dynamicInputs);
            }
        } catch(err) {
            alert("Error al importar el archivo: " + err.message);
        }
        // Reset file input
        dom.importFile.value = '';
    };
    reader.readAsText(file);
}

// Re-añadir el global listener para los textos en francés de lecciones cargadas y tarjetas
dom.outputContent.addEventListener('click', (e) => {
  // 1. Clic en palabra individual
  if (e.target.classList.contains('fr-word')) {
    const word = cleanFrenchWord(e.target.textContent);
    if (word) speakText(word);
    e.stopPropagation();
    return;
  }
  
  // 2. Clic en reproducir frase completa (altavoz)
  if (e.target.classList.contains('fr-sentence-play')) {
    const parent = e.target.closest('.fr-click');
    if (parent) {
        const clone = parent.cloneNode(true);
        const playIcon = clone.querySelector('.fr-sentence-play');
        if (playIcon) playIcon.remove();
        const textToRead = clone.innerText.trim();
        speakText(textToRead);
    }
    e.stopPropagation();
    return;
  }
  
  // 3. Compatibilidad por si queda algún fr-click crudo sin procesar
  if (e.target.classList.contains('fr-click')) {
    const textToRead = e.target.innerText;
    speakText(textToRead);
    e.stopPropagation();
    return;
  }
  
  // Botón de mostrar/ocultar traducción en Práctica de Lectura
  const toggleBtn = e.target.closest('.btn-toggle-trad');
  if (toggleBtn) {
    const esDiv = toggleBtn.nextElementSibling;
    if (esDiv && esDiv.classList.contains('lectura-es-p')) {
      esDiv.classList.toggle('hidden');
      const isHidden = esDiv.classList.contains('hidden');
      toggleBtn.innerHTML = isHidden
        ? '<span class="material-symbols-outlined">visibility</span> Ver traducción'
        : '<span class="material-symbols-outlined">visibility_off</span> Ocultar traducción';
    }
    e.stopPropagation();
    return;
  }
  
  // Lógica de giro para tarjetas 3D
  const cardInner = e.target.closest('.flashcard-inner');
  if(cardInner) {
      cardInner.parentElement.classList.toggle('flipped');
  }
});

// --- INTERACTIVE CHAT ENGINE ---
function renderChatInterface(apiKey) {
    dom.saveBtn.classList.add('hidden'); // Desactivar botón guardar mientras chatea
    dom.copyBtn.classList.add('hidden');
    if (dom.exportHtmlBtn) {
        if (chatHistory.length > 0) {
            dom.exportHtmlBtn.classList.remove('hidden');
        } else {
            dom.exportHtmlBtn.classList.add('hidden');
        }
    }
    
    dom.outputContent.innerHTML = `
      <div class="chat-container">
        <div class="chat-messages" id="chat-messages-box"></div>
        <div class="chat-input-bar">
          <input type="text" id="chat-user-input" placeholder="Responde en francés de Quebec...">
          <button id="chat-send-btn"><span class="material-symbols-outlined">send</span> Enviar</button>
        </div>
      </div>
    `;
    
    const box = document.getElementById('chat-messages-box');
    const input = document.getElementById('chat-user-input');
    const btn = document.getElementById('chat-send-btn');
    
    // Renderizar mensajes del historial
    chatHistory.forEach(msg => {
        const bubble = document.createElement('div');
        bubble.className = `chat-bubble ${msg.role.toLowerCase()}`;
        
        if (msg.role === 'AI') {
            bubble.innerHTML = sanitizeHtml(processFrenchText(marked.parse(preprocessMarkdown(msg.text))));
        } else {
            bubble.textContent = msg.text;
        }
        box.appendChild(bubble);
    });
    box.scrollTop = box.scrollHeight;
    
    // Eventos del input
    btn.addEventListener('click', () => sendChatMessage(apiKey));
    input.addEventListener('keydown', (e) => {
        // isComposing: no enviar mientras se confirma un carácter con un teclado IME
        if (e.key === 'Enter' && !e.isComposing) {
            sendChatMessage(apiKey);
        }
    });
    
    input.focus();
}

async function sendChatMessage(apiKey) {
    const input = document.getElementById('chat-user-input');
    const btn = document.getElementById('chat-send-btn');
    if (!input || !btn) return;
    const text = input.value.trim();
    if(!text) return;
    
    const sessionAtSend = chatSessionId;

    // Deshabilitar inputs
    input.disabled = true;
    btn.disabled = true;
    
    // Guardar mensaje de usuario
    chatHistory.push({ role: 'User', text: text });
    
    // Renderizado inmediato
    const box = document.getElementById('chat-messages-box');
    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble user';
    bubble.textContent = text;
    box.appendChild(bubble);
    box.scrollTop = box.scrollHeight;
    
    input.value = '';
    
    // Prompt dinámico acumulativo con historial (máximo 15 mensajes para evitar límite de tokens)
    const recentHistory = chatHistory.slice(-15);
    const prompt = `Conversación interactiva en francés de Quebec (Nivel: ${currentChatLevel}, Tema: ${currentChatTopic}).
Estás actuando como un hablante nativo entablando un diálogo continuo.
Reglas estrictas de respuesta:
1) Escribe máximo dos frases cortas por turno para mantener la fluidez del diálogo.
2) Si cometí un error gramatical, ortográfico o calco del español en mi último mensaje, debes iniciar tu respuesta escribiendo primero la corrección en español al inicio de tu mensaje separada del diálogo en francés por un salto de línea doble, siguiendo este formato exacto:
[CORRECCIÓN: 
Explicación corta del error y cómo se expresa correctamente.]

Luego continúa el diálogo normalmente en tu personaje en francés. Si mi mensaje no contiene errores, NUNCA incluyas la sección [CORRECCIÓN: ...].
3) Si hay algún modismo o pronunciación típica de Quebec aplicable a lo que dices, añade al final de tu mensaje una nota corta explicativa en cursiva (ej: "*En Quebec se suele decir...*"). No añadas prefijos como "Nota para Quebec:".

Historial de la conversación:
${recentHistory.map(m => `${m.role === 'AI' ? 'Tú (Profesor)' : 'Yo (Estudiante)'}: ${m.text}`).join('\n')}

Por favor responde a mi último mensaje en francés de Quebec continuando el diálogo.`;

    try {
        const responseText = await generateContent(apiKey, prompt);
        // Si el usuario cambió de módulo o reinició el chat mientras esperaba, descartar
        if (sessionAtSend !== chatSessionId || currentModule?.id !== 'chat') return;

        chatHistory.push({ role: 'AI', text: responseText });
        
        const aiBubble = document.createElement('div');
        aiBubble.className = 'chat-bubble ai';
        aiBubble.innerHTML = sanitizeHtml(processFrenchText(marked.parse(preprocessMarkdown(responseText))));
        box.appendChild(aiBubble);
        box.scrollTop = box.scrollHeight;
        
        if (dom.exportHtmlBtn) dom.exportHtmlBtn.classList.remove('hidden');
    } catch(error) {
        if (sessionAtSend !== chatSessionId || currentModule?.id !== 'chat') return;
        // Revertir el mensaje del usuario del historial si la petición falló
        if (chatHistory.length > 0 && chatHistory[chatHistory.length - 1].role === 'User') {
            chatHistory.pop();
        }
        const errBubble = document.createElement('div');
        errBubble.className = 'chat-bubble ai';
        errBubble.style.color = 'var(--error-text)';
        errBubble.style.backgroundColor = 'var(--error)';
        errBubble.textContent = "Error al enviar mensaje: " + error.message;
        box.appendChild(errBubble);
        box.scrollTop = box.scrollHeight;
    } finally {
        if (sessionAtSend === chatSessionId && document.body.contains(input)) {
            input.disabled = false;
            btn.disabled = false;
            input.focus();
        }
    }
}

// --- HELPER AUDIO & PARSER FUNCTIONS ---
function speakText(text, customRate = null) {
    if (!window.speechSynthesis || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const rate = typeof customRate === 'number'
        ? customRate
        : (typeof currentAudioRate !== 'undefined' ? currentAudioRate : 0.9);
    
    const playVoice = () => {
        const voices = window.speechSynthesis.getVoices();
        const frVoices = voices.filter(v => v.lang.startsWith('fr'));
        
        if (frVoices.length > 0) {
            let bestVoice = frVoices.find(v => v.name.includes('Natural') || v.name.includes('Online') || v.name.includes('Google') || v.name.includes('Premium'));
            if (!bestVoice) bestVoice = frVoices.find(v => v.lang.startsWith('fr-CA'));
            if (!bestVoice) bestVoice = frVoices[0];
            
            utterance.voice = bestVoice;
            utterance.lang = bestVoice.lang;
        } else {
            utterance.lang = 'fr-CA'; 
        }
        
        utterance.rate = rate;
        window.speechSynthesis.speak(utterance);
    };

    if (window.speechSynthesis.getVoices().length === 0) {
        window.speechSynthesis.onvoiceschanged = () => {
            playVoice();
            window.speechSynthesis.onvoiceschanged = null;
        };
    } else {
        playVoice();
    }
}
window.speakText = speakText;

function preprocessMarkdown(text) {
    if (typeof text !== 'string') return '';
    let result = text;
    // Si la IA envolvió tarjetas 3D en bloques de código ```html ... ```, quitar las cercas para renderizarlas
    result = result.replace(/```(?:html)?\s*\n?([\s\S]*?<div\s+class="flashcard-container[\s\S]*?)\n?\s*```/gi, '$1');
    // Evitar que marked interprete líneas HTML indentadas (4+ espacios) de las tarjetas como bloques <pre><code>
    if (result.includes('flashcard-container')) {
        result = result.replace(/^[ \t]{2,}(<\/?(?:div|span|br|small)\b)/gim, '$1');
    }
    // Si la IA envolvió el span HTML en backticks de código, removemos los backticks para que se renderice como HTML vivo
    result = result.replace(/`(<span\b[^>]*>.*?<\/span>)`/gi, '$1');
    return result;
}

function processFrenchText(html) {
    // Normalizar "Nota en Quebec" en una sola pasada sin anidar <strong>
    html = html.replace(
        /(?:<(?:strong|b|em|i)\b[^>]*>\s*)*(?:\*|_){0,2}\s*(?:🇨🇦|CA|ca)?\s*Nota (?:para|en|de|sobre) Quebec\s*(?:🇨🇦|CA|ca)?:?\s*(?:\*|_){0,2}(?:\s*<\/(?:strong|b|em|i)>)*\s*:?\s*/gi,
        '<strong class="quebec-note-title">Nota en Quebec: </strong> '
    );
    
    const tempDiv = parseInertHtml(html);
    
    const clickElements = tempDiv.querySelectorAll('.fr-click');
    clickElements.forEach(el => {
        if (el.querySelector('.fr-word')) return; // Ya procesado
        
        const rawText = (el.textContent || '').trim();
        if (!rawText) return;
        const words = rawText.split(/\s+/);
        
        const newContent = words.map(w => `<span class="fr-word">${escapeHtml(w)}</span>`).join(' ');
        
        el.innerHTML = `${newContent} <span class="material-symbols-outlined fr-sentence-play" role="button" tabindex="0" title="Reproducir frase completa" aria-label="Reproducir frase completa">volume_up</span>`;
    });
    
    return tempDiv.innerHTML;
}

// Elimina etiquetas HTML que el LLM haya incluido por error dentro de strings JSON del diccionario
function cleanDictText(val) {
    if (val == null) return '';
    return String(val)
        .replace(/<\/?span\b[^>]*>/gi, '')
        .replace(/<\/?(?:strong|b|em|i)\b[^>]*>/gi, '')
        .trim();
}

function renderDiccionarioHTML(data) {
    if (!data || typeof data !== 'object') {
        return `<div class="error-message">Respuesta de diccionario inválida.</div>`;
    }

    const esc = (v) => escapeHtml(cleanDictText(v));
    let html = `<div class="diccionario-result">`;
    
    const rawOriginal = cleanDictText(data.entrada_original) || cleanDictText(data.palabra_raiz);
    const rawRoot = cleanDictText(data.palabra_raiz) || rawOriginal;

    const originalWord = rawOriginal.toLowerCase();
    const rootWord = rawRoot.toLowerCase();
    const fonetica = cleanDictText(data.fonetica_simplificada);

    // Cabecera
    html += `<div class="diccionario-header" style="margin-bottom: 20px; border-bottom: 1px solid var(--border-color); padding-bottom: 15px;">
        <h2 style="margin: 0; color: var(--text-primary); font-size: 2.2rem; display: flex; align-items: center; gap: 0.5rem;">
            <span class="fr-click">${escapeHtml(originalWord)}</span>
        </h2>
        ${fonetica ? `<div style="font-size: 1.1rem; color: var(--text-secondary); margin-top: 5px; margin-bottom: 12px;">
            [${escapeHtml(fonetica)}]
        </div>` : ''}
        
        <div style="font-size: 0.95rem; color: var(--text-secondary); display: flex; flex-direction: column; gap: 8px; margin-top: 15px;">
            ${rootWord ? `<div><strong>Forma base:</strong> <span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${escapeHtml(rootWord)}</span></div>` : ''}`;
            
    const verboRelClean = cleanDictText(data.verbo_relacionado);
    if (verboRelClean) {
        const verboRel = verboRelClean.toLowerCase();
        if (verboRel !== 'n/a' && verboRel !== rootWord && verboRel !== originalWord) {
            html += `<div><strong>Verbo raíz:</strong> <span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${escapeHtml(verboRel)}</span></div>`;
        }
    }
            
    const generoClean = cleanDictText(data.genero_y_numero);
    if (generoClean && generoClean.toLowerCase() !== 'n/a') {
        html += `<div><strong>Género:</strong> ${escapeHtml(generoClean)}</div>`;
    }

    const formaInfo = cleanDictText(data.notas_gramaticales?.conjugacion_o_forma_original);
    if (formaInfo && formaInfo.toLowerCase() !== 'n/a') {
        html += `<div><strong>Forma analizada:</strong> ${escapeHtml(formaInfo)}</div>`;
    }

    // Sinónimos (soporta array, objeto o string)
    const sinonimosData = data.sinonimos || data.sinonimo;
    if (sinonimosData) {
        let sinItems = '';
        if (Array.isArray(sinonimosData)) {
            sinItems = sinonimosData
                .filter(s => {
                    const fr = typeof s === 'string' ? cleanDictText(s) : cleanDictText(s?.frances);
                    return fr && fr.toLowerCase() !== 'n/a';
                })
                .slice(0, 2)
                .map(s => typeof s === 'string' 
                    ? `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(s)}</span>`
                    : `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(s.frances)}</span> ${cleanDictText(s.espanol) ? `<span style="color: var(--text-secondary); font-size: 0.9em;">(${esc(s.espanol)})</span>` : ''}`)
                .join(', ');
        } else if (typeof sinonimosData === 'object' && cleanDictText(sinonimosData.frances) && cleanDictText(sinonimosData.frances).toLowerCase() !== 'n/a') {
            sinItems = `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(sinonimosData.frances)}</span> ${cleanDictText(sinonimosData.espanol) ? `<span style="color: var(--text-secondary); font-size: 0.9em;">(${esc(sinonimosData.espanol)})</span>` : ''}`;
        } else if (typeof sinonimosData === 'string' && cleanDictText(sinonimosData) && cleanDictText(sinonimosData).toLowerCase() !== 'n/a') {
            sinItems = `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(sinonimosData)}</span>`;
        }
        if (sinItems) {
            html += `<div><strong>Sinónimos:</strong> ${sinItems}</div>`;
        }
    }
    
    // Antónimos (soporta objeto, array o string)
    const antonimoData = data.antonimo || data.antonimos;
    if (antonimoData) {
        let antItems = '';
        if (Array.isArray(antonimoData)) {
            antItems = antonimoData
                .filter(a => {
                    const fr = typeof a === 'string' ? cleanDictText(a) : cleanDictText(a?.frances);
                    return fr && fr.toLowerCase() !== 'n/a';
                })
                .map(a => typeof a === 'string'
                    ? `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(a)}</span>`
                    : `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(a.frances)}</span> ${cleanDictText(a.espanol) ? `<span style="color: var(--text-secondary); font-size: 0.9em;">(${esc(a.espanol)})</span>` : ''}`)
                .join(', ');
        } else if (typeof antonimoData === 'object' && cleanDictText(antonimoData.frances) && cleanDictText(antonimoData.frances).toLowerCase() !== 'n/a') {
            antItems = `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(antonimoData.frances)}</span> ${cleanDictText(antonimoData.espanol) ? `<span style="color: var(--text-secondary); font-size: 0.9em;">(${esc(antonimoData.espanol)})</span>` : ''}`;
        } else if (typeof antonimoData === 'string' && cleanDictText(antonimoData) && cleanDictText(antonimoData).toLowerCase() !== 'n/a') {
            antItems = `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(antonimoData)}</span>`;
        }
        if (antItems) {
            html += `<div><strong>Antónimo:</strong> ${antItems}</div>`;
        }
    }

    html += `</div>
    </div>`;

    // Traducciones
    if (Array.isArray(data.traducciones) && data.traducciones.length > 0) {
        html += `<h3><span class="material-symbols-outlined" style="vertical-align: middle;">translate</span> Traducciones</h3><ul style="list-style-type: none; padding-left: 0;">`;
        data.traducciones.forEach((trad, idx) => {
            if (!trad) return;
            const ejFr = cleanDictText(trad.ejemplo_frances);
            const ejEs = cleanDictText(trad.ejemplo_espanol);
            html += `<li style="margin-bottom: 15px; padding: 5px 0;">
                <strong style="font-size: 1.2rem; color: var(--text-primary);">${idx + 1}. ${esc(trad.significado)}</strong>
                ${ejFr ? `<div style="margin-top: 8px; padding-left: 10px; border-left: 2px solid var(--border-color); font-size: 1rem;"><span class="fr-click">${escapeHtml(ejFr)}</span>${ejEs ? `<br><span style="color: var(--text-secondary); font-size: 0.9em;">${escapeHtml(ejEs)}</span>` : ''}</div>` : ''}
            </li>`;
        });
        html += `</ul>`;
    }

    // Notas y colocaciones
    if (data.notas_gramaticales?.preposiciones && data.notas_gramaticales.preposiciones.length > 0) {
        html += `<h3><span class="material-symbols-outlined" style="vertical-align: middle;">rule</span> Preposiciones</h3>
            <ul style="list-style-type: none; padding-left: 0;">`;
        const preps = Array.isArray(data.notas_gramaticales.preposiciones) ? data.notas_gramaticales.preposiciones : [ { frances: data.notas_gramaticales.preposiciones, espanol: "" } ];
        preps.forEach(prep => {
            if (typeof prep === 'string' && cleanDictText(prep)) {
                html += `<li style="margin-bottom: 15px; padding: 5px 0;"><span class="fr-click">${esc(prep)}</span></li>`;
            } else if (prep && cleanDictText(prep.frances)) {
                const ejFr = cleanDictText(prep.ejemplo_frances);
                const ejEs = cleanDictText(prep.ejemplo_espanol);
                html += `<li style="margin-bottom: 15px; padding: 5px 0;">
                    <div><strong class="fr-click" style="font-size: 1.1rem; color: var(--text-primary);">${esc(prep.frances)}</strong> ${cleanDictText(prep.espanol) ? `<span style="color: var(--text-secondary); font-size: 0.9em;">(${esc(prep.espanol)})</span>` : ''}</div>
                    ${ejFr ? `<div style="margin-top: 8px; padding-left: 10px; border-left: 2px solid var(--border-color); font-size: 1rem;"><span class="fr-click">${escapeHtml(ejFr)}</span>${ejEs ? `<br><span style="color: var(--text-secondary); font-size: 0.9em;">${escapeHtml(ejEs)}</span>` : ''}</div>` : ''}
                </li>`;
            }
        });
        html += `</ul>`;
    }
    
    if (Array.isArray(data.colocaciones) && data.colocaciones.length > 0) {
        html += `<h3><span class="material-symbols-outlined" style="vertical-align: middle;">link</span> Colocaciones</h3>
            <ul style="list-style-type: none; padding-left: 0;">`;
        data.colocaciones.forEach(col => {
            if (typeof col === 'string' && cleanDictText(col)) {
                html += `<li style="margin-bottom: 15px; padding: 5px 0;"><span class="fr-click">${esc(col)}</span></li>`;
            } else if (col && cleanDictText(col.frances)) {
                const ejFr = cleanDictText(col.ejemplo_frances);
                const ejEs = cleanDictText(col.ejemplo_espanol);
                html += `<li style="margin-bottom: 15px; padding: 5px 0;">
                    <div><strong class="fr-click" style="font-size: 1.1rem; color: var(--text-primary);">${esc(col.frances)}</strong> ${cleanDictText(col.espanol) ? `<span style="color: var(--text-secondary); font-size: 0.9em;">(${esc(col.espanol)})</span>` : ''}</div>
                    ${ejFr ? `<div style="margin-top: 8px; padding-left: 10px; border-left: 2px solid var(--border-color); font-size: 1rem;"><span class="fr-click">${escapeHtml(ejFr)}</span>${ejEs ? `<br><span style="color: var(--text-secondary); font-size: 0.9em;">${escapeHtml(ejEs)}</span>` : ''}</div>` : ''}
                </li>`;
            }
        });
        html += `</ul>`;
    }

    // Diferencias regionales
    const difReg = cleanDictText(data.diferencias_regionales);
    if (difReg && difReg.toLowerCase() !== 'uso estándar' && difReg.toLowerCase() !== 'n/a') {
        html += `<h3><span class="material-symbols-outlined" style="vertical-align: middle;">public</span> Diferencias Regionales</h3>
        <div style="margin-bottom: 15px; padding: 5px 0;">
            <p style="margin: 0; font-size: 1.05rem;">${escapeHtml(difReg)}</p>
        </div>`;
    }

    // Micro-historia
    const mhFr = cleanDictText(data.micro_historia?.frances);
    const mhEs = cleanDictText(data.micro_historia?.espanol);
    if (mhFr || mhEs) {
        html += `<h3><span class="material-symbols-outlined" style="vertical-align: middle;">auto_stories</span> Micro-historia</h3>
        <ul style="list-style-type: none; padding-left: 0;">
            <li style="margin-bottom: 15px; padding: 5px 0;">
                ${mhFr ? `<div style="font-size: 1.05rem; line-height: 1.6;"><span class="fr-click">${escapeHtml(mhFr)}</span></div>` : ''}
                ${mhEs ? `<div style="color: var(--text-secondary); font-size: 0.95em; margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--border-color);">${escapeHtml(mhEs)}</div>` : ''}
            </li>
        </ul>`;
    }

    html += `</div>`;
    return html;
}

function renderLecturaLayout(text, moduleType = 'lectura') {
    const lines = text.split('\n');
    let frenchLines = [];
    let spanishLines = [];
    let explicacionLines = [];
    let nivelLines = [];
    
    let currentSection = ''; // 'fr', 'es', 'explicacion', 'nivel'
    
    for (let line of lines) {
        const trimmedLine = line.trim();
        const isHeadingLine = /^#{1,4}\s+/.test(trimmedLine) || (/^\*\*[^*]+\*\*:?$/.test(trimmedLine) && trimmedLine.length < 100);
        const lowerLine = trimmedLine.toLowerCase();

        if (isHeadingLine) {
            if (currentSection !== 'nivel' && (lowerLine.includes('nivel detectado') || lowerLine.includes('nivel cefr') || lowerLine.includes('evaluación del nivel') || lowerLine.includes('evaluacion del nivel'))) {
                currentSection = 'nivel';
                continue;
            } else if (currentSection !== 'fr' && (lowerLine.includes('texto en francés') || lowerLine.includes('texto en frances') || lowerLine.includes('diálogo en francés') || lowerLine.includes('dialogo en frances'))) {
                currentSection = 'fr';
                continue;
            } else if (currentSection !== 'es' && (lowerLine.includes('traducción al español') || lowerLine.includes('traduccion al espanol') || (lowerLine.includes('traducción') && !lowerLine.includes('ejemplo')))) {
                currentSection = 'es';
                continue;
            } else if (currentSection !== 'explicacion' && (lowerLine.includes('glosario') || lowerLine.includes('explicación de la lectura') || lowerLine.includes('explicacion de la lectura') || lowerLine.includes('explicación del diálogo') || lowerLine.includes('explicacion del dialogo') || lowerLine.includes('explicación del texto') || lowerLine.includes('explicacion del texto'))) {
                currentSection = 'explicacion';
                continue;
            }
        }
        
        if (currentSection === 'nivel') {
            nivelLines.push(line);
        } else if (currentSection === 'fr') {
            frenchLines.push(line);
        } else if (currentSection === 'es') {
            spanishLines.push(line);
        } else if (currentSection === 'explicacion') {
            explicacionLines.push(line);
        }
    }
    
    if (frenchLines.length === 0 && spanishLines.length === 0 && explicacionLines.length === 0 && nivelLines.length === 0) {
        const fallbackHtml = processFrenchText(marked.parse(preprocessMarkdown(text)));
        return sanitizeHtml(fallbackHtml, ['type']);
    }
    
    const frenchMd = frenchLines.join('\n').trim();
    const spanishMd = spanishLines.join('\n').trim();
    const explicacionMd = explicacionLines.join('\n').trim();
    const nivelMd = nivelLines.join('\n').trim();
    
    let explicacionHtml = marked.parse(preprocessMarkdown(explicacionMd));
    explicacionHtml = processFrenchText(explicacionHtml);
    
    let nivelHtml = '';
    if (nivelMd) {
        nivelHtml = marked.parse(preprocessMarkdown(nivelMd));
        nivelHtml = processFrenchText(nivelHtml);
    }
    
    // Extracción de palabras/expresiones de la explicación para el resaltado especial en el texto
    const tempDiv = parseInertHtml(explicacionHtml);
    const expSpans = tempDiv.querySelectorAll('.fr-word');
    const expWords = new Set();
    const stopWords = new Set([
      'le', 'la', 'les', 'l', 'un', 'une', 'des', 'du', 'de', 'd', 'au', 'aux',
      'et', 'ou', 'où', 'mais', 'donc', 'or', 'ni', 'car', 'que', 'qui', 'quoi', 'dont',
      'ce', 'cet', 'cette', 'ces', 'mon', 'ton', 'son', 'ma', 'ta', 'sa', 'mes', 'tes', 'ses',
      'notre', 'votre', 'leur', 'nos', 'vos', 'leurs', 'je', 'tu', 'il', 'elle', 'on', 'nous',
      'vous', 'ils', 'elles', 'me', 'te', 'se', 'y', 'en', 'lui', 'a', 'à', 'dans',
      'par', 'pour', 'sur', 'sous', 'avec', 'sans', 'chez', 'est', 'sont', 'été', 'être', 'avoir',
      'ai', 'as', 'avons', 'avez', 'ont', 'fait', 'plus', 'très', 'tout', 'tous', 'toute', 'toutes',
      'bien', 'si', 'c', 's', 'j', 'm', 'n', 't', 'qu', 'n/a'
    ]);
    
    expSpans.forEach(span => {
        const word = cleanFrenchWord(span.textContent).toLowerCase();
        if (word && word.length > 2 && !stopWords.has(word)) {
            expWords.add(word);
        }
    });
    
    const highlightWordsInHtml = (html) => {
        const tempFr = parseInertHtml(html);
        const frSpans = tempFr.querySelectorAll('.fr-word');
        frSpans.forEach(span => {
            const textClean = cleanFrenchWord(span.textContent).toLowerCase();
            if (expWords.has(textClean)) {
                span.classList.add('glosario-highlight');
            }
        });
        return tempFr.innerHTML;
    };
    
    // Separar párrafos en francés y español (soportando saltos dobles, <br> o saltos de línea entre etiquetas span, sin partir spans en la misma línea)
    let normFrenchMd = frenchMd.replace(/<br\s*\/?>/gi, '\n\n').replace(/<\/span>[ \t]*\n[ \t]*<span/gi, '</span>\n\n<span');
    let normSpanishMd = spanishMd.replace(/<br\s*\/?>/gi, '\n\n').replace(/<\/span>[ \t]*\n[ \t]*<span/gi, '</span>\n\n<span');
    
    let frParagraphs = normFrenchMd.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    let esParagraphs = normSpanishMd.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    
    // Resiliencia: Si el LLM no separó con doble salto de línea pero hay múltiples líneas o párrafos
    if (frParagraphs.length === 1 && normFrenchMd.split('\n').filter(p => p.trim().length > 0).length > 1) {
        const lines = normFrenchMd.split('\n').map(p => p.trim()).filter(Boolean);
        if (lines.length > 1) frParagraphs = lines;
    }
    if (esParagraphs.length !== frParagraphs.length && frParagraphs.length > 1) {
        const esLines = normSpanishMd.split('\n').map(p => p.trim()).filter(Boolean);
        if (esLines.length === frParagraphs.length) {
            esParagraphs = esLines;
        } else if (esParagraphs.length === 1 && esLines.length > 1) {
            esParagraphs = esLines;
        }
    }
    if (frParagraphs.length === 1 && esParagraphs.length === 1) {
        const frLines = normFrenchMd.split('\n').map(p => p.trim()).filter(Boolean);
        const esLines = normSpanishMd.split('\n').map(p => p.trim()).filter(Boolean);
        if (frLines.length > 1 && frLines.length === esLines.length) {
            frParagraphs = frLines;
            esParagraphs = esLines;
        }
    }
    
    let paragraphsHtml = '';
    const maxLen = Math.max(frParagraphs.length, esParagraphs.length);
    
    for (let i = 0; i < maxLen; i++) {
        let frHtml = frParagraphs[i] ? processFrenchText(marked.parse(preprocessMarkdown(frParagraphs[i]))) : '';
        if (frHtml) {
            frHtml = highlightWordsInHtml(frHtml);
        }
        
        let esHtml = esParagraphs[i] ? marked.parse(preprocessMarkdown(esParagraphs[i])) : '';
        
        paragraphsHtml += `
        <div class="lectura-paragraph-group">
            <div class="lectura-fr-p">${frHtml}</div>
            ${esHtml ? `
            <button class="btn-toggle-trad" type="button">
                <span class="material-symbols-outlined">visibility</span> Ver traducción
            </button>
            <div class="lectura-es-p hidden">${esHtml}</div>
            ` : ''}
        </div>
        `;
    }
    
    const isDialogo = moduleType === 'dialogo';
    const isAnalizador = moduleType === 'analizador';
    let headerTitle = 'Texto en Francés y Traducción';
    if (isDialogo) headerTitle = 'Diálogo en Francés y Traducción';
    if (isAnalizador) headerTitle = 'Texto Fragmentado y Traducción';

    let headerIcon = 'menu_book';
    if (isDialogo) headerIcon = 'record_voice_over';
    if (isAnalizador) headerIcon = 'document_scanner';

    let expTitle = 'Explicación de la Lectura';
    if (isDialogo) expTitle = 'Explicación del Diálogo';
    if (isAnalizador) expTitle = 'Explicación del Texto';

    const finalHtml = `
    <div class="lectura-container">
        ${nivelHtml ? `
        <div class="analizador-nivel-badge">
            <h3 class="lectura-header" style="margin-top:0; border-bottom: none; padding-bottom: 0.5rem;"><span class="material-symbols-outlined">grade</span> Nivel Detectado y Evaluación</h3>
            <div class="nivel-badge-body">${nivelHtml}</div>
        </div>
        ` : ''}
        <div class="lectura-main-text">
            <h3 class="lectura-header"><span class="material-symbols-outlined">${headerIcon}</span> ${headerTitle}</h3>
            <div class="lectura-paragraphs-wrapper">
                ${paragraphsHtml}
            </div>
        </div>
        
        ${explicacionHtml ? `
        <div class="lectura-explicacion">
            <h3 class="lectura-header"><span class="material-symbols-outlined">analytics</span> ${expTitle}</h3>
            <div class="lectura-body">${explicacionHtml}</div>
        </div>
        ` : ''}
    </div>
    `;
    
    return sanitizeHtml(finalHtml, ['type']);
}

function renderPronunciadorView(initialText = '') {
    dom.dynamicInputs.innerHTML = `
      <div class="pronunciador-simple-view" style="padding: 1rem 0 2rem 0; text-align: center;">
        <div class="textarea-wrapper" style="position: relative; margin-bottom: 2.2rem; text-align: left;">
          <textarea id="pronunciador-simple-text" placeholder="Escribe aquí la frase en francés..." style="width: 100%; min-height: 180px; padding: 1.4rem; font-size: 1.25rem; border: 2px solid var(--md-sys-color-outline-variant); border-radius: 16px; outline: none; resize: vertical; font-family: var(--font-family); color: var(--text-primary); background: var(--md-sys-color-surface-container-high); box-shadow: none; transition: border-color 0.2s, background-color 0.2s;"></textarea>
          <button type="button" id="pronunciador-clear-btn" class="hidden" title="Borrar texto" style="position: absolute; top: 1rem; right: 1rem; background: var(--md-sys-color-surface-container-highest); border: none; border-radius: 50%; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; cursor: pointer; color: var(--md-sys-color-on-surface-variant); transition: all 0.2s;"><span class="material-symbols-outlined" style="font-size: 1.1rem;">close</span></button>
        </div>
        
        <div style="display: flex; justify-content: center; margin-bottom: 1.6rem;">
          <button type="button" id="pronunciador-circle-btn" title="Escuchar pronunciación" style="width: 56px; height: 56px; border-radius: 50%; background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container); border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: var(--elevation-1); transition: transform 0.15s ease, background-color 0.2s ease, box-shadow 0.2s ease;">
            <span class="material-symbols-outlined" style="font-size: 1.8rem;">volume_up</span>
          </button>
        </div>
        
        <div style="display: flex; align-items: center; justify-content: center; gap: 0.8rem; flex-wrap: wrap;">
          <span style="font-size: 1rem; font-weight: 600; color: var(--md-sys-color-on-surface-variant); margin-right: 0.2rem;">Velocidad:</span>
          <button type="button" class="btn-speed-pill ${pronunciadorAudioRate === 1.0 ? 'active' : ''}" data-rate="1.0">100%</button>
          <button type="button" class="btn-speed-pill ${pronunciadorAudioRate === 0.75 ? 'active' : ''}" data-rate="0.75">75%</button>
          <button type="button" class="btn-speed-pill ${pronunciadorAudioRate === 0.5 ? 'active' : ''}" data-rate="0.5">50%</button>
          <button type="button" class="btn-speed-pill ${pronunciadorAudioRate === 0.25 ? 'active' : ''}" data-rate="0.25">25%</button>
        </div>

        <div style="margin-top: 1.8rem; display: flex; justify-content: center;">
          <button type="button" id="pronunciador-export-btn" style="padding: 0.6rem 1.4rem; border-radius: 9999px; gap: 0.5rem; background: var(--md-sys-color-surface-container); border: 1px solid var(--md-sys-color-outline-variant); color: var(--text-primary); font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; font-family: var(--font-family); transition: all 0.2s;" title="Exportar como HTML interactivo con audio">
            <span class="material-symbols-outlined" style="font-size: 1.2rem;">html</span> Exportar a HTML
          </button>
        </div>
      </div>
    `;

    const textarea = document.getElementById('pronunciador-simple-text');
    const clearBtn = document.getElementById('pronunciador-clear-btn');
    const circleBtn = document.getElementById('pronunciador-circle-btn');
    const pronExportBtn = document.getElementById('pronunciador-export-btn');
    const speedPills = document.querySelectorAll('.btn-speed-pill');

    if (pronExportBtn && textarea) {
        pronExportBtn.addEventListener('click', () => {
            const text = textarea.value.trim();
            if (!text) {
                alert("Por favor escribe o pega un texto en francés antes de exportar.");
                textarea.focus();
                return;
            }
            
            const rawHtml = `<div style="font-size: 1.25rem; line-height: 2; padding: 1rem 0;">
                <p><span class="fr-click">${escapeHtml(text)}</span></p>
            </div>`;
            
            const processed = processFrenchText(rawHtml);
            const title = text.substring(0, 35) + (text.length > 35 ? '...' : '');
            
            exportDirectHTML(title, getModuleTitle('pronunciador'), processed, pronExportBtn);
        });
    }

    if (textarea) {
        if (initialText) {
            textarea.value = initialText;
            if (clearBtn) clearBtn.classList.remove('hidden');
        }
        textarea.addEventListener('input', () => {
            if (textarea.value.trim() !== '') {
                if (clearBtn) clearBtn.classList.remove('hidden');
            } else {
                if (clearBtn) clearBtn.classList.add('hidden');
            }
        });
        textarea.addEventListener('focus', () => {
            textarea.style.borderColor = 'var(--md-sys-color-primary)';
            textarea.style.backgroundColor = 'var(--md-sys-color-surface-container-highest)';
        });
        textarea.addEventListener('blur', () => {
            textarea.style.borderColor = 'var(--md-sys-color-outline-variant)';
            textarea.style.backgroundColor = 'var(--md-sys-color-surface-container-high)';
        });
        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                textarea.value = '';
                clearBtn.classList.add('hidden');
                textarea.focus();
                if (window.speechSynthesis) window.speechSynthesis.cancel();
            });
        }
    }

    if (circleBtn && textarea) {
        circleBtn.addEventListener('mouseover', () => {
            circleBtn.style.transform = 'scale(1.06)';
            circleBtn.style.backgroundColor = 'var(--md-sys-color-primary)';
            circleBtn.style.color = 'var(--md-sys-color-on-primary)';
            circleBtn.style.boxShadow = 'var(--elevation-2)';
        });
        circleBtn.addEventListener('mouseout', () => {
            circleBtn.style.transform = 'scale(1)';
            circleBtn.style.backgroundColor = 'var(--md-sys-color-primary-container)';
            circleBtn.style.color = 'var(--md-sys-color-on-primary-container)';
            circleBtn.style.boxShadow = 'var(--elevation-1)';
        });
        circleBtn.addEventListener('mousedown', () => {
            circleBtn.style.transform = 'scale(0.95)';
        });
        circleBtn.addEventListener('mouseup', () => {
            circleBtn.style.transform = 'scale(1.06)';
        });

        circleBtn.addEventListener('click', () => {
            const text = textarea.value.trim();
            if (!text) {
                textarea.focus();
                textarea.style.borderColor = 'var(--md-sys-color-error)';
                setTimeout(() => {
                    textarea.style.borderColor = document.activeElement === textarea
                        ? 'var(--md-sys-color-primary)'
                        : 'var(--md-sys-color-outline-variant)';
                }, 1000);
                return;
            }
            speakText(text, pronunciadorAudioRate);
        });
    }

    speedPills.forEach(pill => {
        pill.addEventListener('click', () => {
            speedPills.forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            
            pronunciadorAudioRate = parseFloat(pill.dataset.rate) || 1.0;
            if (textarea && textarea.value.trim()) {
                speakText(textarea.value.trim(), pronunciadorAudioRate);
            }
        });
    });
}

// Iniciar app
init();
