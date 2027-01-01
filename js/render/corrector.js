// Corrector de Textos: el texto original del estudiante se guarda delante de la respuesta
// ("### Tu texto") y, en el texto corregido, se resaltan las palabras que cambiaron.
import { cleanFrenchWord, escapeHtml } from '../html.js';

const ORIGINAL_HEADING = 'Tu texto';
const CORRECTED_HEADING = 'texto corregido';

// Antepone el texto del estudiante a la respuesta, para verlo, guardarlo y comparar
export function withOriginalText(original, responseText) {
  const quoted = String(original ?? '').trim().split('\n').map(line => `> ${escapeHtml(line)}`).join('\n');
  return `### <span class="material-symbols-outlined">edit</span> ${ORIGINAL_HEADING}\n${quoted}\n\n${responseText}`;
}

const headingText = (h) => {
  const probe = h.cloneNode(true);
  probe.querySelectorAll('.material-symbols-outlined').forEach(icon => icon.remove());
  return probe.textContent.trim().toLowerCase();
};

// Elementos entre un título y el siguiente del mismo nivel o superior
function sectionNodes(heading) {
  const level = Number(heading.tagName[1]);
  const nodes = [];
  for (let node = heading.nextElementSibling; node; node = node.nextElementSibling) {
    if (/^H[1-6]$/.test(node.tagName) && Number(node.tagName[1]) <= level) break;
    nodes.push(node);
  }
  return nodes;
}

// Palabras comparables: sin la puntuación de los bordes (un "?" suelto no cuenta como cambio)
const tokenKey = (w) => cleanFrenchWord(w);

// Índices de `b` que forman parte de la subsecuencia común más larga con `a`
function commonIndexes(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const kept = new Set();
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { kept.add(j); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return kept;
}

// Marca con .fr-corrected las palabras del texto corregido que no estaban en el texto original.
// Devuelve cuántas se marcaron (0 si falta alguna de las dos secciones).
export function highlightCorrections(container) {
  const headings = Array.from(container.querySelectorAll('h2, h3, h4'));
  const originalHeading = headings.find(h => headingText(h) === ORIGINAL_HEADING.toLowerCase());
  const correctedHeading = headings.find(h => headingText(h).includes(CORRECTED_HEADING));
  if (!originalHeading || !correctedHeading) return 0;

  const originalText = sectionNodes(originalHeading).map(n => n.textContent).join(' ');
  const originalKeys = originalText.split(/\s+/).map(tokenKey).filter(Boolean);
  const words = sectionNodes(correctedHeading).flatMap(n => Array.from(n.querySelectorAll('.fr-word')))
    .map(el => ({ el, key: tokenKey(el.textContent) }))
    .filter(w => w.key);
  // Textos muy largos: la comparación palabra a palabra sería demasiado costosa
  if (!words.length || originalKeys.length * words.length > 4_000_000) return 0;

  const kept = commonIndexes(originalKeys, words.map(w => w.key));
  let count = 0;
  words.forEach((w, idx) => {
    if (kept.has(idx)) return;
    w.el.classList.add('fr-corrected');
    w.el.title = 'Corregido';
    count++;
  });
  if (count) {
    const legend = container.ownerDocument.createElement('p');
    legend.className = 'correction-legend';
    legend.innerHTML = 'En <span class="correction-swatch">verde</span>, lo que cambió respecto a tu texto.';
    correctedHeading.after(legend);
  }
  return count;
}
