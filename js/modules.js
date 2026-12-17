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

export function findModule(id) {
  return modules.find(m => m.id === id) || null;
}
