import { traductorModule } from './modules/traductor.js';
import { diccionarioModule } from './modules/diccionario.js';
import { conjugadorModule } from './modules/conjugador.js';
import { lecturaModule } from './modules/lectura.js';
import { dialogoModule } from './modules/dialogo.js';
import { analizadorModule } from './modules/analizador.js';
import { pronunciadorModule } from './modules/pronunciador.js';
import { correctorModule } from './modules/corrector.js';
import { flashcardsModule } from './modules/flashcards.js';
import { flashcardsFrasesModule } from './modules/flashcards_frases.js';
import { chatModule } from './modules/chat.js';
import { gramaticaModule } from './modules/gramatica.js';
import { quizModule } from './modules/quiz.js';
import { inmersionModule } from './modules/inmersion.js';
import { savedLessonsModule } from './modules/saved_lessons.js';

// Propiedades opcionales de cada módulo (además de id, title, icon, inputs...):
//  - layout: 'lectura'      → la respuesta se muestra con la vista bilingüe de lectura
//  - usesLevelGuide: true   → el prompt incluye la guía del nivel MCER (data/levels/Niveau_XX.md)
//  - fixedInputPanel: true  → el panel de entrada no se contrae al mostrar la respuesta
//  - flashcardType: 'word' | 'phrase' → la respuesta se puede añadir al mazo personal de tarjetas
//  - deckType: 'word' | 'phrase'      → el módulo muestra y repasa ese tipo de tarjetas del mazo personal
//  - adaptsToLevel: true    → al prompt se le añade el nivel elegido en "Mi nivel" (js/prompts.js)
//  - practice: true         → la respuesta tiene ejercicios: sus soluciones (### Respuestas) se ocultan
//                             y se muestra la caja para escribir y corregir las respuestas
//  - group + variantLabel   → varios módulos comparten una sola entrada del menú (ver MODULE_GROUPS);
//                             dentro se elige la variante (Texto / Diálogo, Palabras / Frases).
//                             Cada variante conserva su id y su título, así que las lecciones y los
//                             mazos guardados con ella se siguen abriendo igual.
//  - retired: true          → ya no aparece en el menú; se conserva solo para abrir las lecciones
//                             que se guardaron con él
export const modules = [
  traductorModule,
  diccionarioModule,
  conjugadorModule,
  lecturaModule,
  dialogoModule,
  analizadorModule,
  pronunciadorModule,
  correctorModule,
  flashcardsModule,
  flashcardsFrasesModule,
  chatModule,
  gramaticaModule,
  quizModule,
  inmersionModule,
  savedLessonsModule
];

// Entradas del menú que agrupan varios módulos
export const MODULE_GROUPS = {
  lectura: { title: 'Práctica de Lectura', icon: 'chrome_reader_mode', switchLabel: 'Tipo de texto' },
  tarjetas: { title: 'Tarjetas de Memoria', icon: 'style', switchLabel: 'Tipo de tarjetas' }
};

// Módulos de un grupo, en el orden de la lista (vacío si el módulo no tiene grupo)
export function groupVariants(module) {
  if (!module || !module.group) return [];
  return modules.filter(m => m.group === module.group && !m.retired);
}

// Entradas del menú: los módulos retirados no salen y cada grupo sale una sola vez, con su primer módulo
export function navEntries() {
  const seen = new Set();
  const entries = [];
  modules.forEach(m => {
    if (m.retired) return;
    if (!m.group) { entries.push({ id: m.id, title: m.title, icon: m.icon, ids: [m.id] }); return; }
    if (seen.has(m.group)) return;
    seen.add(m.group);
    const g = MODULE_GROUPS[m.group];
    entries.push({ id: m.id, group: m.group, title: g.title, icon: g.icon, ids: groupVariants(m).map(v => v.id) });
  });
  return entries;
}

export function findModule(id) {
  return modules.find(m => m.id === id) || null;
}
