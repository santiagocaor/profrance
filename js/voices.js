// Elección de la voz francesa del navegador. Cada navegador trae sus propias voces
// (Edge: «Microsoft … Online (Natural)», Chrome/Brave: «Google français»…), así que la
// elección se guarda solo en este navegador y, si esa voz no existe aquí, se elige otra sola.

export const VOICE_KEY = 'frenchVoice';

/**
 * Devuelve la mejor voz francesa de la lista. Si `preferredName` está disponible, esa.
 * Si no: natural de Quebec/Canadá > natural de Francia > otra natural > cualquiera de Canadá > Francia > resto.
 * Autocontenida: el HTML exportado la copia con toString().
 */
export function pickFrenchVoice(voices, preferredName) {
  const fr = (voices || []).filter(v => v && typeof v.lang === 'string' && v.lang.toLowerCase().startsWith('fr'));
  if (fr.length === 0) return null;
  if (preferredName) {
    const chosen = fr.find(v => v.name === preferredName);
    if (chosen) return chosen;
  }
  const score = (v) => {
    const lang = v.lang.toLowerCase().replace('_', '-');
    const natural = /natural|online|neural|premium|enhanced|google/i.test(v.name);
    let s = 0;
    if (natural) s += 10;
    if (lang === 'fr-ca') s += 5;
    else if (lang === 'fr-fr' || lang === 'fr') s += 3;
    if (/natural/i.test(v.name)) s += 1; // «Natural» de Edge suena mejor que «Online» a secas
    return s;
  };
  return fr.reduce((best, v) => (score(v) > score(best) ? v : best), fr[0]);
}

export function getPreferredVoiceName() {
  try { return localStorage.getItem(VOICE_KEY) || ''; } catch (_) { return ''; }
}

export function setPreferredVoiceName(name) {
  try {
    if (name) localStorage.setItem(VOICE_KEY, name);
    else localStorage.removeItem(VOICE_KEY);
  } catch (_) { /* almacenamiento no disponible */ }
}

const REGIONS = { CA: 'Quebec / Canadá', FR: 'Francia', BE: 'Bélgica', CH: 'Suiza' };

export function voiceRegion(voice) {
  const code = (voice.lang.split(/[-_]/)[1] || 'FR').toUpperCase();
  return REGIONS[code] || code;
}

/** Nombre corto para el menú: «Microsoft Sylvie Online (Natural) - French (Canada)» → «Sylvie · natural» */
export function voiceLabel(voice) {
  const natural = /natural|online|neural|premium|enhanced/i.test(voice.name);
  let name = voice.name
    .replace(/^(Microsoft|Apple)\s+/i, '')
    .replace(/\s*-\s*French.*$/i, '')
    .replace(/\s*\((Natural|Neural|Premium|Enhanced)\)/gi, '')
    .replace(/\s+Online\b/i, '')
    .trim();
  if (!name) name = voice.name;
  return natural ? `${name} · natural` : name;
}
