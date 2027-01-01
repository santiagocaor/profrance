// Exporta una lección como un archivo HTML independiente e interactivo (con audio)
import { cleanFrenchWord, escapeHtml, sanitizeHtml } from './html.js';
import { showButtonFeedback } from './ui.js';
import { pickFrenchVoice, getPreferredVoiceName } from './voices.js';

// --- EXPORTAR A HTML INTERACTIVO CON AUDIO (UNIVERSAL PARA TODAS LAS SECCIONES) ---
export function exportDirectHTML(lessonTitle, moduleTitle, contentHtml, triggerBtn = null) {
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
    .fr-word.fr-corrected { background-color: #bbf7d0; color: #14532d; text-decoration: underline 2px #16a34a; text-underline-offset: 3px; }
    .correction-swatch { background-color: #bbf7d0; color: #14532d; padding: 0.1rem 0.35rem; border-radius: 8px; }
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
    .quebec-note-title { color: #1F5FBF; font-weight: 700; }
    .quebec-note, p:has(> .quebec-note-title), li:has(> .quebec-note-title) { background: #E6EEFB; color: #0B2F66; border-left: 4px solid #1F5FBF; border-radius: 0 16px 16px 0; padding: 0.75rem 1rem; list-style: none; }
    .chat-correction { background: #FCE8E6; color: #5C120D; border-left: 4px solid #B3261E; border-radius: 0 12px 12px 0; padding: 0.6rem 0.8rem; margin-bottom: 0.75rem; }
    .chat-correction-title { display: flex; align-items: center; gap: 0.3rem; color: #B3261E; font-weight: 700; font-size: 0.9rem; }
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
    .answer-reveal { margin: 1.2rem 0; border: 1px solid #ddd; border-radius: 12px; }
    .answer-reveal > summary { display: flex; align-items: center; gap: 0.4rem; min-height: 44px; padding: 0.6rem 1rem; font-weight: 600; cursor: pointer; }
    .answer-reveal > :not(summary) { margin-left: 1rem; margin-right: 1rem; }
    @media (max-width: 768px) {
      .markdown-body table { display: block; width: max-content; max-width: 100%; overflow-x: auto; }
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
    .flashcard-tag { position: absolute; top: 0.75rem; left: 0.75rem; max-width: 60%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container); border-radius: 999px; padding: 0.15rem 0.65rem; font-size: 0.75rem; font-weight: 600; }
    .flashcard-back .flashcard-tag { background: var(--md-sys-color-primary); color: #fff; }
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
    const pickFrenchVoice = (${pickFrenchVoice.toString()});
    // Voz elegida en Ajustes al exportar; si este navegador no la tiene, se elige otra sola
    const preferredVoiceName = ${JSON.stringify(getPreferredVoiceName()).replace(/</g, '\\u003c')};

    function speakText(text) {
      if (!window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      
      const playVoice = () => {
        const voices = window.speechSynthesis.getVoices();
        const bestVoice = pickFrenchVoice(voices, preferredVoiceName);
        if (bestVoice) {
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
    if (triggerBtn) showButtonFeedback(triggerBtn);
}
