// Utilidades de HTML y texto: escapado, sanitización y procesado del texto en francés
import DOMPurify from 'dompurify';

// Utilidad para escapar HTML en mensajes de error y textos dinámicos (prevención XSS)
export function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

// Documento inerte (sin contexto de navegación): el HTML que se asigna en él no carga
// recursos ni ejecuta manejadores como onerror/onload. Un <div> creado con
// document.createElement SÍ los ejecuta aunque no esté insertado en la página, por eso
// todo procesamiento intermedio de HTML no sanitizado (salida del modelo) debe pasar por aquí.
const inertDocument = document.implementation.createHTMLDocument('');

export function parseInertHtml(html) {
  const container = inertDocument.createElement('div');
  container.innerHTML = html;
  return container;
}

// Sanitización centralizada de HTML (DOMPurify va incluido en la compilación, no depende de un CDN)
export function sanitizeHtml(html, extraAttrs = []) {
  return DOMPurify.sanitize(html, { ADD_ATTR: ['class', 'style', 'title', ...extraAttrs] });
}

// Texto legible para copiar: quita los iconos (cuyo nombre, p. ej. "menu_book", se leería como texto)
// y las etiquetas HTML, conserva el Markdown y deja como mucho una línea en blanco seguida.
export function toPlainText(html) {
  const container = parseInertHtml(String(html ?? '').replace(/<br\s*\/?>/gi, '\n'));
  container.querySelectorAll('.material-symbols-outlined').forEach(icon => icon.remove());
  return container.textContent
    .split('\n')
    .map(line => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Limpia puntuación al inicio y al final de una palabra francesa sin destruir apóstrofes ni guiones internos
export function cleanFrenchWord(rawWord) {
  return String(rawWord || '')
    .replace(/^[.,/#!$%^&*;:{}=_`~()?"'«»„“”’‘—–\-¡¿\[\]]+|[.,/#!$%^&*;:{}=_`~()?"'«»„“”’‘—–\-¡¿\[\]]+$/g, '')
    .trim();
}

// Utilidad para extraer y parsear JSON de forma robusta ignorando markdown codeblocks o texto adicional
export function cleanAndParseJSON(str) {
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

export function preprocessMarkdown(text) {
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

export function processFrenchText(html) {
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

// Oculta las secciones de soluciones ("Respuestas", "Soluciones"…) de los ejercicios dentro de
// un desplegable <details>, para que el estudiante intente responder antes de verlas.
// Se aplica al HTML ya procesado (antes de sanitizar); DOMPurify conserva <details>/<summary>.
const ANSWER_HEADING_RE = /^\s*(respuestas|soluciones|solución|soluciones y evaluación|respuestas y evaluación)\b/i;

export function collapseAnswerSections(html) {
  const container = parseInertHtml(html);
  const headings = Array.from(container.querySelectorAll('h2, h3, h4'));
  let changed = false;

  headings.forEach(heading => {
    if (heading.parentNode !== container) return;
    const probe = heading.cloneNode(true);
    probe.querySelectorAll('.material-symbols-outlined').forEach(icon => icon.remove());
    if (!ANSWER_HEADING_RE.test(probe.textContent)) return;

    const level = Number(heading.tagName[1]);
    const details = container.ownerDocument.createElement('details');
    details.className = 'answer-reveal';
    const summary = container.ownerDocument.createElement('summary');
    summary.innerHTML = '<span class="material-symbols-outlined">visibility</span> Ver respuestas';
    details.appendChild(summary);

    // La sección abarca hasta el siguiente título del mismo nivel o superior
    let node = heading.nextSibling;
    container.insertBefore(details, heading);
    details.appendChild(heading);
    while (node) {
      const next = node.nextSibling;
      if (node.nodeType === 1 && /^H[1-6]$/.test(node.tagName) && Number(node.tagName[1]) <= level) break;
      details.appendChild(node);
      node = next;
    }
    changed = true;
  });

  return changed ? container.innerHTML : html;
}
