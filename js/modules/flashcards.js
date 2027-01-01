import { userText } from '../prompts.js';

export const flashcardsModule = {
  id: 'flashcards',
  group: 'tarjetas',
  variantLabel: 'Palabras',
  deckType: 'word',
  title: 'Tarjetas de Memoria',
  icon: 'style',
  adaptsToLevel: true,
  description: 'Genera tarjetas de repaso fonético-contextuales.',
  inputs: [
    { id: 'input_lista', label: 'Lista de palabras (hasta 20)', type: 'textarea', placeholder: 'Palabra 1, Palabra 2...' }
  ],
  generatePrompt: (data) => `Convierte esta lista de palabras en un mazo de tarjetas 3D (una tarjeta por palabra, máximo 20, sin repetir):
${userText('lista_usuario', data.input_lista)}
Si una palabra llega en español, crea la tarjeta con su equivalente en francés. Si llega conjugada o en plural, usa su forma base. Para sustantivos, escribe el artículo (le, la, l', un, une) delante de la palabra en francés para mostrar el género.
Reglas estrictas de formato y brevedad:
1. NO escribas explicaciones, notas de Quebec, comentarios entre paréntesis, asteriscos (*) ni texto fuera del HTML.
2. En "flashcard-translation": escribe ÚNICAMENTE de 1 a 3 traducciones cortas separadas por comas (máximo 5 palabras en total; ej: "Manta, cobija, portada"). NUNCA escribas párrafos ni notas aquí.
3. En cada "flashcard-example": escribe una frase corta y cotidiana en francés (máximo 8 palabras) y su traducción directa y breve al español (sin notas adicionales).
4. Por cada palabra, devuelve EXACTAMENTE la siguiente estructura HTML:

<div class="flashcard-container">
  <div class="flashcard-inner">
    <div class="flashcard-front">
      <div class="flashcard-word"><span class="fr-click">[Palabra en Francés]</span></div>
      <div class="flashcard-pronunciation">[Pronunciación corta adaptada al español]</div>
      <div class="flashcard-hint">Haz clic para voltear</div>
    </div>
    <div class="flashcard-back">
      <div class="flashcard-translation">[1 a 3 traducciones cortas al Español]</div>
      <div class="flashcard-example" style="margin-bottom: 0.5rem;"><span class="fr-click">[Ejemplo corto 1 en francés]</span><br><small>[Traducción corta del ejemplo 1]</small></div>
      <div class="flashcard-example"><span class="fr-click">[Ejemplo corto 2 en francés]</span><br><small>[Traducción corta del ejemplo 2]</small></div>
    </div>
  </div>
</div>`
};
