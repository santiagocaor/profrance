// Vista de lectura bilingüe (Lectura, Diálogo...): texto en francés, traducción y explicaciones
import { marked } from 'marked';
import { cleanFrenchWord, collapseAnswerSections, parseInertHtml, preprocessMarkdown, processFrenchText, sanitizeHtml } from '../html.js';

export function renderLecturaLayout(text, moduleType = 'lectura') {
    const lines = text.split('\n');
    let frenchLines = [];
    let spanishLines = [];
    let explicacionLines = [];
    let nivelLines = [];
    let comprensionLines = [];
    
    let currentSection = ''; // 'fr', 'es', 'explicacion', 'nivel', 'comprension'
    
    for (let line of lines) {
        const trimmedLine = line.trim();
        const isHeadingLine = /^#{1,4}\s+/.test(trimmedLine) || (/^\*\*[^*]+\*\*:?$/.test(trimmedLine) && trimmedLine.length < 100);
        const lowerLine = trimmedLine.toLowerCase();

        // Las preguntas de comprensión (Analizador) y sus respuestas van siempre al final
        if (currentSection === 'comprension') {
            comprensionLines.push(line);
            continue;
        }
        if (isHeadingLine && /^#{1,4}\s+/.test(trimmedLine) && (lowerLine.includes('preguntas de comprensión') || lowerLine.includes('preguntas de comprension'))) {
            currentSection = 'comprension';
            comprensionLines.push(line);
            continue;
        }

        if (isHeadingLine) {
            if (currentSection !== 'nivel' && (lowerLine.includes('nivel detectado') || lowerLine.includes('nivel cefr') || lowerLine.includes('evaluación del nivel') || lowerLine.includes('evaluacion del nivel'))) {
                currentSection = 'nivel';
                continue;
            } else if (currentSection !== 'fr' && (lowerLine.includes('texto en francés') || lowerLine.includes('texto en frances') || lowerLine.includes('diálogo en francés') || lowerLine.includes('dialogo en frances'))) {
                currentSection = 'fr';
                continue;
            } else if (currentSection !== 'es' && (lowerLine.includes('traducción al español') || lowerLine.includes('traduccion al espanol') || (lowerLine.includes('traducción') && !lowerLine.includes('ejemplo')))) {
                currentSection = 'es';
                continue;
            } else if (currentSection !== 'explicacion' && (lowerLine.includes('glosario') || lowerLine.includes('explicación de la lectura') || lowerLine.includes('explicacion de la lectura') || lowerLine.includes('explicación del diálogo') || lowerLine.includes('explicacion del dialogo') || lowerLine.includes('explicación del texto') || lowerLine.includes('explicacion del texto'))) {
                currentSection = 'explicacion';
                continue;
            }
        }
        
        if (currentSection === 'nivel') {
            nivelLines.push(line);
        } else if (currentSection === 'fr') {
            frenchLines.push(line);
        } else if (currentSection === 'es') {
            spanishLines.push(line);
        } else if (currentSection === 'explicacion') {
            explicacionLines.push(line);
        }
    }
    
    if (frenchLines.length === 0 && spanishLines.length === 0 && explicacionLines.length === 0 && nivelLines.length === 0) {
        const fallbackHtml = collapseAnswerSections(processFrenchText(marked.parse(preprocessMarkdown(text))));
        return sanitizeHtml(fallbackHtml, ['type']);
    }
    
    const frenchMd = frenchLines.join('\n').trim();
    const spanishMd = spanishLines.join('\n').trim();
    const explicacionMd = explicacionLines.join('\n').trim();
    const nivelMd = nivelLines.join('\n').trim();
    const comprensionMd = comprensionLines.join('\n').trim();
    // Las soluciones quedan ocultas hasta pulsar "Ver respuestas"
    const comprensionHtml = comprensionMd
        ? collapseAnswerSections(processFrenchText(marked.parse(preprocessMarkdown(comprensionMd))))
        : '';
    
    let explicacionHtml = marked.parse(preprocessMarkdown(explicacionMd));
    explicacionHtml = processFrenchText(explicacionHtml);
    
    let nivelHtml = '';
    if (nivelMd) {
        nivelHtml = marked.parse(preprocessMarkdown(nivelMd));
        nivelHtml = processFrenchText(nivelHtml);
    }
    
    // Extracción de palabras/expresiones de la explicación para el resaltado especial en el texto
    const tempDiv = parseInertHtml(explicacionHtml);
    const expSpans = tempDiv.querySelectorAll('.fr-word');
    const expWords = new Set();
    const stopWords = new Set([
      'le', 'la', 'les', 'l', 'un', 'une', 'des', 'du', 'de', 'd', 'au', 'aux',
      'et', 'ou', 'où', 'mais', 'donc', 'or', 'ni', 'car', 'que', 'qui', 'quoi', 'dont',
      'ce', 'cet', 'cette', 'ces', 'mon', 'ton', 'son', 'ma', 'ta', 'sa', 'mes', 'tes', 'ses',
      'notre', 'votre', 'leur', 'nos', 'vos', 'leurs', 'je', 'tu', 'il', 'elle', 'on', 'nous',
      'vous', 'ils', 'elles', 'me', 'te', 'se', 'y', 'en', 'lui', 'a', 'à', 'dans',
      'par', 'pour', 'sur', 'sous', 'avec', 'sans', 'chez', 'est', 'sont', 'été', 'être', 'avoir',
      'ai', 'as', 'avons', 'avez', 'ont', 'fait', 'plus', 'très', 'tout', 'tous', 'toute', 'toutes',
      'bien', 'si', 'c', 's', 'j', 'm', 'n', 't', 'qu', 'n/a'
    ]);
    
    expSpans.forEach(span => {
        const word = cleanFrenchWord(span.textContent).toLowerCase();
        if (word && word.length > 2 && !stopWords.has(word)) {
            expWords.add(word);
        }
    });
    
    const highlightWordsInHtml = (html) => {
        const tempFr = parseInertHtml(html);
        const frSpans = tempFr.querySelectorAll('.fr-word');
        frSpans.forEach(span => {
            const textClean = cleanFrenchWord(span.textContent).toLowerCase();
            if (expWords.has(textClean)) {
                span.classList.add('glosario-highlight');
            }
        });
        return tempFr.innerHTML;
    };
    
    // Separar párrafos en francés y español (soportando saltos dobles, <br> o saltos de línea entre etiquetas span, sin partir spans en la misma línea)
    let normFrenchMd = frenchMd.replace(/<br\s*\/?>/gi, '\n\n').replace(/<\/span>[ \t]*\n[ \t]*<span/gi, '</span>\n\n<span');
    let normSpanishMd = spanishMd.replace(/<br\s*\/?>/gi, '\n\n').replace(/<\/span>[ \t]*\n[ \t]*<span/gi, '</span>\n\n<span');
    
    let frParagraphs = normFrenchMd.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    let esParagraphs = normSpanishMd.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    
    // Resiliencia: Si el LLM no separó con doble salto de línea pero hay múltiples líneas o párrafos
    if (frParagraphs.length === 1 && normFrenchMd.split('\n').filter(p => p.trim().length > 0).length > 1) {
        const lines = normFrenchMd.split('\n').map(p => p.trim()).filter(Boolean);
        if (lines.length > 1) frParagraphs = lines;
    }
    if (esParagraphs.length !== frParagraphs.length && frParagraphs.length > 1) {
        const esLines = normSpanishMd.split('\n').map(p => p.trim()).filter(Boolean);
        if (esLines.length === frParagraphs.length) {
            esParagraphs = esLines;
        } else if (esParagraphs.length === 1 && esLines.length > 1) {
            esParagraphs = esLines;
        }
    }
    if (frParagraphs.length === 1 && esParagraphs.length === 1) {
        const frLines = normFrenchMd.split('\n').map(p => p.trim()).filter(Boolean);
        const esLines = normSpanishMd.split('\n').map(p => p.trim()).filter(Boolean);
        if (frLines.length > 1 && frLines.length === esLines.length) {
            frParagraphs = frLines;
            esParagraphs = esLines;
        }
    }
    
    let paragraphsHtml = '';
    const maxLen = Math.max(frParagraphs.length, esParagraphs.length);
    
    for (let i = 0; i < maxLen; i++) {
        let frHtml = frParagraphs[i] ? processFrenchText(marked.parse(preprocessMarkdown(frParagraphs[i]))) : '';
        if (frHtml) {
            frHtml = highlightWordsInHtml(frHtml);
        }
        
        let esHtml = esParagraphs[i] ? marked.parse(preprocessMarkdown(esParagraphs[i])) : '';
        
        paragraphsHtml += `
        <div class="lectura-paragraph-group">
            <div class="lectura-fr-p">${frHtml}</div>
            ${esHtml ? `
            <button class="btn-toggle-trad" type="button">
                <span class="material-symbols-outlined">visibility</span> Ver traducción
            </button>
            <div class="lectura-es-p hidden">${esHtml}</div>
            ` : ''}
        </div>
        `;
    }
    
    const isDialogo = moduleType === 'dialogo';
    const isAnalizador = moduleType === 'analizador';
    let headerTitle = 'Texto en Francés y Traducción';
    if (isDialogo) headerTitle = 'Diálogo en Francés y Traducción';
    if (isAnalizador) headerTitle = 'Texto Fragmentado y Traducción';

    let headerIcon = 'menu_book';
    if (isDialogo) headerIcon = 'record_voice_over';
    if (isAnalizador) headerIcon = 'document_scanner';

    let expTitle = 'Explicación de la Lectura';
    if (isDialogo) expTitle = 'Explicación del Diálogo';
    if (isAnalizador) expTitle = 'Explicación del Texto';

    const finalHtml = `
    <div class="lectura-container">
        ${nivelHtml ? `
        <div class="analizador-nivel-badge">
            <h3 class="lectura-header" style="margin-top:0; border-bottom: none; padding-bottom: 0.5rem;"><span class="material-symbols-outlined">grade</span> Nivel Detectado y Evaluación</h3>
            <div class="nivel-badge-body">${nivelHtml}</div>
        </div>
        ` : ''}
        <div class="lectura-main-text">
            <h3 class="lectura-header"><span class="material-symbols-outlined">${headerIcon}</span> ${headerTitle}</h3>
            <div class="lectura-paragraphs-wrapper">
                ${paragraphsHtml}
            </div>
        </div>
        
        ${explicacionHtml ? `
        <div class="lectura-explicacion">
            <h3 class="lectura-header"><span class="material-symbols-outlined">analytics</span> ${expTitle}</h3>
            <div class="lectura-body">${explicacionHtml}</div>
        </div>
        ` : ''}

        ${comprensionHtml ? `
        <div class="lectura-explicacion lectura-comprension">
            <div class="lectura-body">${comprensionHtml}</div>
        </div>
        ` : ''}
    </div>
    `;
    
    return sanitizeHtml(finalHtml, ['type']);
}
