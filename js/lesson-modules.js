// Módulo al que pertenece cada lección guardada.
// Las lecciones guardan `moduleId` (estable) además de `module` (título visible, para mostrar).
// Las lecciones antiguas solo tienen `module`: se resuelven por el título actual o por un alias antiguo.
import { modules, findModule } from './modules.js';

export const KNOWN_MODULE_IDS = new Set(modules.map(m => m.id));

// Títulos con los que se guardaron lecciones en versiones anteriores de la app
export const LEGACY_MODULE_TITLES = {
  'Traductor Inteligente': 'traductor',
  'Pronunciador y Fonética': 'pronunciador',
  'diccionario': 'diccionario',
  // Enero 2027: las carpetas de mazos guardados cambiaron de nombre
  'Tarjetas de Memoria': 'flashcards',
  'Tarjetas de Frases': 'flashcards_frases'
};

export function getModuleTitle(moduleId) {
  return findModule(moduleId)?.title || null;
}

export function resolveLessonModuleId(lesson) {
  if (!lesson) return null;
  if (KNOWN_MODULE_IDS.has(lesson.moduleId)) return lesson.moduleId;
  const byTitle = modules.find(m => m.title === lesson.module);
  if (byTitle) return byTitle.id;
  return LEGACY_MODULE_TITLES[lesson.module] || null;
}

// Nombre de la carpeta en "Mis Lecciones Guardadas": el título ACTUAL del módulo, para que
// renombrar un módulo no separe sus lecciones antiguas de las nuevas
export function lessonFolderName(lesson) {
  const moduleId = resolveLessonModuleId(lesson);
  return (moduleId && getModuleTitle(moduleId)) || lesson.module || 'General';
}
