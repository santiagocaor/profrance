// Mazo personal de tarjetas: se crean a partir de respuestas que ya dio la IA (Diccionario y
// Traductor), sin otra consulta. Las palabras van a Tarjetas de Memoria y las frases a Tarjetas de Frases.
import { escapeHtml } from './html.js';

// Límites compartidos con firestore.rules (isValidFlashcard)
export const CARD_TEXT_MAX = 1000;
export const CARD_PRONUNCIATION_MAX = 200;
export const CARD_EXAMPLES_MAX = 2;
export const CARD_EXAMPLE_TEXT_MAX = 500;
export const FLASHCARD_FIELDS = ['id', 'type', 'fr', 'es', 'pronunciation', 'examples', 'updatedAt'];

const normalize = (text) => String(text ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

// Hash FNV-1a de 32 bits: id estable y válido en Firestore para la misma palabra o frase
function hashText(text) {
  let h = 0x811c9dc5;
  for (const ch of text.toLowerCase()) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Tarjeta de palabra a partir del JSON del Diccionario (null si faltan datos) */
export function makeWordCard(dictData) {
  if (!dictData || typeof dictData !== 'object') return null;
  const fr = normalize(dictData.palabra_raiz || dictData.entrada_original);
  const meanings = Array.isArray(dictData.traducciones) ? dictData.traducciones.filter(t => t && typeof t === 'object') : [];
  const es = meanings
    .map(t => normalize(t.significado))
    .filter(Boolean)
    .slice(0, 3)
    .join(', ');
  if (!fr || !es) return null;

  const card = {
    id: `w_${hashText(fr)}`,
    type: 'word',
    fr,
    es,
    examples: meanings
      .map(t => ({ fr: normalize(t.ejemplo_frances), es: normalize(t.ejemplo_espanol) }))
      .filter(ex => ex.fr && ex.es)
      .slice(0, CARD_EXAMPLES_MAX),
    updatedAt: new Date().toISOString()
  };
  const pronunciation = normalize(dictData.fonetica_simplificada);
  if (pronunciation) card.pronunciation = pronunciation;
  return card;
}

/** Tarjeta de frase: español al frente, francés al reverso */
export function makePhraseCard(fr, es) {
  fr = normalize(fr);
  es = normalize(es);
  if (!fr || !es) return null;
  return { id: `p_${hashText(fr)}`, type: 'phrase', fr, es, updatedAt: new Date().toISOString() };
}

// Texto visible de un elemento sin los iconos (el altavoz se escribe "volume_up" como texto)
function visibleText(el) {
  const clone = el.cloneNode(true);
  clone.querySelectorAll('.material-symbols-outlined').forEach(n => n.remove());
  return normalize(clone.textContent);
}

const comparable = (text) => normalize(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Frase francesa y su traducción al español a partir de la respuesta del Traductor.
 * El prompt del Traductor pide: título, la frase en francés (.fr-click) y, si el texto original
 * estaba en francés, la traducción al español en el párrafo siguiente.
 * `sourceText` es el texto que escribió el usuario (null para una lección guardada).
 */
export function extractTranslationPair(container, sourceText) {
  const first = container.querySelector('.fr-click');
  if (!first) return null;
  const fr = visibleText(first);

  // Texto escrito en español: es la traducción al español
  if (sourceText && comparable(sourceText) && comparable(sourceText) !== comparable(fr)) {
    return { fr, es: normalize(sourceText) };
  }

  // Texto escrito en francés (o lección guardada): el español va en el bloque siguiente
  let block = first;
  while (block.parentElement && block.parentElement !== container) block = block.parentElement;
  for (let el = block.nextElementSibling; el && !/^H[1-6]$/.test(el.tagName); el = el.nextElementSibling) {
    if (el.matches('.fr-click') || el.querySelector('.fr-click')) continue;
    const es = visibleText(el);
    if (es) return { fr, es };
  }
  return null;
}

export function isValidCard(card) {
  const isText = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;
  return Boolean(card)
    && typeof card.id === 'string' && /^[wp]_[0-9a-f]{8}$/.test(card.id)
    && (card.type === 'word' || card.type === 'phrase')
    && isText(card.fr, CARD_TEXT_MAX)
    && isText(card.es, CARD_TEXT_MAX)
    && (card.pronunciation === undefined || isText(card.pronunciation, CARD_PRONUNCIATION_MAX))
    && (card.examples === undefined || (Array.isArray(card.examples) && card.examples.length <= CARD_EXAMPLES_MAX
      && card.examples.every(ex => ex && isText(ex.fr, CARD_EXAMPLE_TEXT_MAX) && isText(ex.es, CARD_EXAMPLE_TEXT_MAX))));
}

/** Normaliza una tarjeta de un respaldo importado (null si no es válida) */
export function sanitizeImportedCard(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.type !== 'word' && raw.type !== 'phrase') return null;
  const base = { id: raw.id, type: raw.type, fr: normalize(raw.fr), es: normalize(raw.es) };
  if (typeof raw.pronunciation === 'string' && normalize(raw.pronunciation)) base.pronunciation = normalize(raw.pronunciation);
  if (Array.isArray(raw.examples)) {
    base.examples = raw.examples
      .filter(ex => ex && typeof ex === 'object')
      .map(ex => ({ fr: normalize(ex.fr), es: normalize(ex.es) }))
      .filter(ex => ex.fr && ex.es)
      .slice(0, CARD_EXAMPLES_MAX);
  }
  base.updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt.length <= 40 ? raw.updatedAt : new Date().toISOString();
  return isValidCard(base) ? base : null;
}

/** HTML del mazo con la misma estructura que las tarjetas que genera la IA (mismos estilos y volteo) */
export function renderDeckHTML(cards) {
  return cards.map(card => {
    if (card.type === 'phrase') {
      return `<div class="flashcard-container flashcard-phrase-container">
  <div class="flashcard-inner">
    <div class="flashcard-front">
      <div class="flashcard-phrase-es">${escapeHtml(card.es)}</div>
      <div class="flashcard-hint">Haz clic para voltear</div>
    </div>
    <div class="flashcard-back">
      <div class="flashcard-phrase"><span class="fr-click">${escapeHtml(card.fr)}</span></div>
    </div>
  </div>
</div>`;
    }
    const examples = (card.examples || []).map(ex =>
      `<div class="flashcard-example"><span class="fr-click">${escapeHtml(ex.fr)}</span><br><small>${escapeHtml(ex.es)}</small></div>`
    ).join('\n      ');
    return `<div class="flashcard-container">
  <div class="flashcard-inner">
    <div class="flashcard-front">
      <div class="flashcard-word"><span class="fr-click">${escapeHtml(card.fr)}</span></div>
      ${card.pronunciation ? `<div class="flashcard-pronunciation">${escapeHtml(card.pronunciation)}</div>` : ''}
      <div class="flashcard-hint">Haz clic para voltear</div>
    </div>
    <div class="flashcard-back">
      <div class="flashcard-translation">${escapeHtml(card.es)}</div>
      ${examples}
    </div>
  </div>
</div>`;
  }).join('\n');
}

// ==========================================
// ETIQUETAS DE LOS MAZOS DE FRASES
// ==========================================
// La etiqueta (Trabajo, Restaurante...) va dentro del contenido de la lección, en cada tarjeta,
// así se guarda, se sincroniza y se exporta sin campos nuevos en la base de datos.

export const TAG_MAX = 40;
export const DEFAULT_PHRASE_TAGS = ['Saludos', 'Trabajo', 'Restaurante', 'Banco', 'Compras', 'Transporte', 'Salud', 'Viajes', 'Vivienda'];

/** Etiqueta limpia: una línea, sin espacios de más, con mayúscula inicial y como mucho TAG_MAX caracteres */
export function normalizeTag(text) {
  const tag = normalize(String(text ?? '').replace(/[<>]/g, '')).slice(0, TAG_MAX).trim();
  return tag ? tag.charAt(0).toLocaleUpperCase('es') + tag.slice(1) : '';
}

const decodeEntities = (text) => String(text)
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/**
 * Etiqueta que sugirió la IA: el prompt le pide una primera línea <div class="phrase-tag-suggestion">X</div>.
 * Devuelve la etiqueta y el texto sin esa línea.
 */
export function takeSuggestedTag(responseText) {
  const text = String(responseText ?? '');
  const re = /<div class="phrase-tag-suggestion"[^>]*>([\s\S]*?)<\/div>\s*/i;
  const match = text.match(re);
  if (!match) return { tag: '', text };
  return { tag: normalizeTag(decodeEntities(match[1].replace(/<[^>]*>/g, ''))), text: text.replace(re, '') };
}

/** Añade la etiqueta a cada cara de las tarjetas (y quita una etiqueta anterior, si la había) */
export function applyPhraseTag(html, tag) {
  const clean = String(html ?? '').replace(/<div class="flashcard-tag"[^>]*>[\s\S]*?<\/div>\s*/gi, '');
  tag = normalizeTag(tag);
  if (!tag) return clean;
  const badge = `<div class="flashcard-tag">${escapeHtml(tag)}</div>`;
  return clean.replace(/<div class="flashcard-(front|back)"[^>]*>/gi, (open) => `${open}\n      ${badge}`);
}

/** Etiqueta de un mazo de frases guardado ('' si no tiene) */
export function getPhraseTag(html) {
  const match = String(html ?? '').match(/<div class="flashcard-tag"[^>]*>([\s\S]*?)<\/div>/i);
  return match ? normalizeTag(decodeEntities(match[1])) : '';
}
