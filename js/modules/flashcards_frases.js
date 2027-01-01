import { userText } from '../prompts.js';
import { DEFAULT_PHRASE_TAGS } from '../flashcards.js';

// Si el usuario no eligió etiqueta, la IA sugiere una (de las que ya usa, o una nueva)
function tagInstruction(data) {
  if (data.input_etiqueta && data.input_etiqueta.trim()) return '';
  const known = [...new Set([...(data.etiquetas_usadas || []), ...DEFAULT_PHRASE_TAGS])].join(', ');
  return `

Etiqueta del mazo: elige UNA etiqueta corta en español (una o dos palabras) que describa el tema de todas las frases.
Si encaja, usa una de estas: ${known}. Si ninguna encaja, crea una nueva.
Escríbela en la PRIMERA línea, antes de las tarjetas, exactamente así:
<div class="phrase-tag-suggestion">[Etiqueta]</div>`;
}

export const flashcardsFrasesModule = {
  id: 'flashcards_frases',
  group: 'tarjetas',
  variantLabel: 'Frases',
  deckType: 'phrase',
  title: 'Tarjetas de Frases',
  icon: 'auto_awesome_motion',
  adaptsToLevel: true,
  description: 'Genera tarjetas de memoria 3D con la frase en español al frente y en francés al reverso.',
  inputs: [
    { 
      id: 'input_frases', 
      label: 'Lista de frases, expresiones o situaciones (hasta 15)', 
      type: 'textarea', 
      placeholder: 'Escribe las frases en español o francés, o situaciones cotidianas. Ej:\n- ¿Me puedes traer la cuenta, por favor?\n- No entiendo lo que estás diciendo\n- Tengo mucha prisa hoy\n- ¿A qué hora abre la tienda?' 
    },
    {
      id: 'input_etiqueta',
      label: 'Etiqueta (opcional)',
      type: 'text',
      optional: true,
      tagSuggestions: true,
      placeholder: 'Elige una o escribe una nueva. Si la dejas vacía, la IA sugiere una',
      datalist: DEFAULT_PHRASE_TAGS
    }
  ],
  generatePrompt: (data) => `Convierte esta lista de frases o situaciones en un mazo de tarjetas de memoria 3D (una tarjeta por elemento, máximo 15):
${userText('lista_usuario', data.input_frases)}
Si un elemento está en francés, pon su traducción al español en el frente y el francés original (corregido si tiene errores) al reverso. Si es una situación (ej.: "pedir la cuenta"), escribe en el frente una frase típica en español para esa situación.

Instrucciones estrictas de formato y contenido:
1. En la PRIMERA CARA (Front): Escribe ÚNICAMENTE la frase en ESPAÑOL.
2. En el REVERSO (Back): Escribe la frase traducida al FRANCÉS (francés natural y cotidiano / Quebec) envuelta estrictamente en <span class="fr-click">...</span> para habilitar el audio interactivo.
3. NO incluyas guías de pronunciación fonética.
4. NO indiques si es formal o informal, ni notas de registro, ni notas de Quebec, ni asteriscos (*) dentro de la tarjeta.
5. NO incluyas explicaciones, introducciones ni ningún texto fuera del HTML.

Por cada frase, devuelve EXACTAMENTE la siguiente estructura HTML:

<div class="flashcard-container flashcard-phrase-container">
  <div class="flashcard-inner">
    <div class="flashcard-front">
      <div class="flashcard-phrase-es">[Frase en Español]</div>
      <div class="flashcard-hint">Haz clic para voltear</div>
    </div>
    <div class="flashcard-back">
      <div class="flashcard-phrase"><span class="fr-click">[Frase en Francés]</span></div>
    </div>
  </div>
</div>${tagInstruction(data)}`
};
