// Ficha de una palabra del Diccionario (a partir del JSON del modelo)
import { escapeHtml } from '../html.js';

// Elimina etiquetas HTML que el LLM haya incluido por error dentro de strings JSON del diccionario
export function cleanDictText(val) {
    if (val == null) return '';
    return String(val)
        .replace(/<\/?span\b[^>]*>/gi, '')
        .replace(/<\/?(?:strong|b|em|i)\b[^>]*>/gi, '')
        .trim();
}

export function renderDiccionarioHTML(data) {
    if (!data || typeof data !== 'object') {
        return `<div class="error-message">Respuesta de diccionario inválida.</div>`;
    }

    const esc = (v) => escapeHtml(cleanDictText(v));
    let html = `<div class="diccionario-result">`;
    
    const rawOriginal = cleanDictText(data.entrada_original) || cleanDictText(data.palabra_raiz);
    const rawRoot = cleanDictText(data.palabra_raiz) || rawOriginal;

    const originalWord = rawOriginal.toLowerCase();
    const rootWord = rawRoot.toLowerCase();
    const fonetica = cleanDictText(data.fonetica_simplificada);

    // Cabecera
    html += `<div class="diccionario-header" style="margin-bottom: 20px; border-bottom: 1px solid var(--border-color); padding-bottom: 15px;">
        <h2 style="margin: 0; color: var(--text-primary); font-size: 2.2rem; display: flex; align-items: center; gap: 0.5rem;">
            <span class="fr-click">${escapeHtml(originalWord)}</span>
        </h2>
        ${fonetica ? `<div style="font-size: 1.1rem; color: var(--text-secondary); margin-top: 5px; margin-bottom: 12px;">
            [${escapeHtml(fonetica)}]
        </div>` : ''}
        
        <div style="font-size: 0.95rem; color: var(--text-secondary); display: flex; flex-direction: column; gap: 8px; margin-top: 15px;">
            ${rootWord ? `<div><strong>Forma base:</strong> <span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${escapeHtml(rootWord)}</span></div>` : ''}`;
            
    const verboRelClean = cleanDictText(data.verbo_relacionado);
    if (verboRelClean) {
        const verboRel = verboRelClean.toLowerCase();
        if (verboRel !== 'n/a' && verboRel !== rootWord && verboRel !== originalWord) {
            html += `<div><strong>Verbo raíz:</strong> <span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${escapeHtml(verboRel)}</span></div>`;
        }
    }
            
    const generoClean = cleanDictText(data.genero_y_numero);
    if (generoClean && generoClean.toLowerCase() !== 'n/a') {
        html += `<div><strong>Género:</strong> ${escapeHtml(generoClean)}</div>`;
    }

    const formaInfo = cleanDictText(data.notas_gramaticales?.conjugacion_o_forma_original);
    if (formaInfo && formaInfo.toLowerCase() !== 'n/a') {
        html += `<div><strong>Forma analizada:</strong> ${escapeHtml(formaInfo)}</div>`;
    }

    // Sinónimos (soporta array, objeto o string)
    const sinonimosData = data.sinonimos || data.sinonimo;
    if (sinonimosData) {
        let sinItems = '';
        if (Array.isArray(sinonimosData)) {
            sinItems = sinonimosData
                .filter(s => {
                    const fr = typeof s === 'string' ? cleanDictText(s) : cleanDictText(s?.frances);
                    return fr && fr.toLowerCase() !== 'n/a';
                })
                .slice(0, 2)
                .map(s => typeof s === 'string' 
                    ? `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(s)}</span>`
                    : `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(s.frances)}</span> ${cleanDictText(s.espanol) ? `<span style="color: var(--text-secondary); font-size: 0.9em;">(${esc(s.espanol)})</span>` : ''}`)
                .join(', ');
        } else if (typeof sinonimosData === 'object' && cleanDictText(sinonimosData.frances) && cleanDictText(sinonimosData.frances).toLowerCase() !== 'n/a') {
            sinItems = `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(sinonimosData.frances)}</span> ${cleanDictText(sinonimosData.espanol) ? `<span style="color: var(--text-secondary); font-size: 0.9em;">(${esc(sinonimosData.espanol)})</span>` : ''}`;
        } else if (typeof sinonimosData === 'string' && cleanDictText(sinonimosData) && cleanDictText(sinonimosData).toLowerCase() !== 'n/a') {
            sinItems = `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(sinonimosData)}</span>`;
        }
        if (sinItems) {
            html += `<div><strong>Sinónimos:</strong> ${sinItems}</div>`;
        }
    }
    
    // Antónimos (soporta objeto, array o string)
    const antonimoData = data.antonimo || data.antonimos;
    if (antonimoData) {
        let antItems = '';
        if (Array.isArray(antonimoData)) {
            antItems = antonimoData
                .filter(a => {
                    const fr = typeof a === 'string' ? cleanDictText(a) : cleanDictText(a?.frances);
                    return fr && fr.toLowerCase() !== 'n/a';
                })
                .map(a => typeof a === 'string'
                    ? `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(a)}</span>`
                    : `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(a.frances)}</span> ${cleanDictText(a.espanol) ? `<span style="color: var(--text-secondary); font-size: 0.9em;">(${esc(a.espanol)})</span>` : ''}`)
                .join(', ');
        } else if (typeof antonimoData === 'object' && cleanDictText(antonimoData.frances) && cleanDictText(antonimoData.frances).toLowerCase() !== 'n/a') {
            antItems = `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(antonimoData.frances)}</span> ${cleanDictText(antonimoData.espanol) ? `<span style="color: var(--text-secondary); font-size: 0.9em;">(${esc(antonimoData.espanol)})</span>` : ''}`;
        } else if (typeof antonimoData === 'string' && cleanDictText(antonimoData) && cleanDictText(antonimoData).toLowerCase() !== 'n/a') {
            antItems = `<span class="fr-click" style="font-weight: bold; color: var(--text-primary);">${esc(antonimoData)}</span>`;
        }
        if (antItems) {
            html += `<div><strong>Antónimo:</strong> ${antItems}</div>`;
        }
    }

    html += `</div>
    </div>`;

    // Traducciones
    if (Array.isArray(data.traducciones) && data.traducciones.length > 0) {
        html += `<h3><span class="material-symbols-outlined" style="vertical-align: middle;">translate</span> Traducciones</h3><ul style="list-style-type: none; padding-left: 0;">`;
        data.traducciones.forEach((trad, idx) => {
            if (!trad) return;
            const ejFr = cleanDictText(trad.ejemplo_frances);
            const ejEs = cleanDictText(trad.ejemplo_espanol);
            html += `<li style="margin-bottom: 15px; padding: 5px 0;">
                <strong style="font-size: 1.2rem; color: var(--text-primary);">${idx + 1}. ${esc(trad.significado)}</strong>
                ${ejFr ? `<div style="margin-top: 8px; padding-left: 10px; border-left: 2px solid var(--border-color); font-size: 1rem;"><span class="fr-click">${escapeHtml(ejFr)}</span>${ejEs ? `<br><span style="color: var(--text-secondary); font-size: 0.9em;">${escapeHtml(ejEs)}</span>` : ''}</div>` : ''}
            </li>`;
        });
        html += `</ul>`;
    }

    // Notas y colocaciones
    if (data.notas_gramaticales?.preposiciones && data.notas_gramaticales.preposiciones.length > 0) {
        html += `<h3><span class="material-symbols-outlined" style="vertical-align: middle;">rule</span> Preposiciones</h3>
            <ul style="list-style-type: none; padding-left: 0;">`;
        const preps = Array.isArray(data.notas_gramaticales.preposiciones) ? data.notas_gramaticales.preposiciones : [ { frances: data.notas_gramaticales.preposiciones, espanol: "" } ];
        preps.forEach(prep => {
            if (typeof prep === 'string' && cleanDictText(prep)) {
                html += `<li style="margin-bottom: 15px; padding: 5px 0;"><span class="fr-click">${esc(prep)}</span></li>`;
            } else if (prep && cleanDictText(prep.frances)) {
                const ejFr = cleanDictText(prep.ejemplo_frances);
                const ejEs = cleanDictText(prep.ejemplo_espanol);
                html += `<li style="margin-bottom: 15px; padding: 5px 0;">
                    <div><strong class="fr-click" style="font-size: 1.1rem; color: var(--text-primary);">${esc(prep.frances)}</strong> ${cleanDictText(prep.espanol) ? `<span style="color: var(--text-secondary); font-size: 0.9em;">(${esc(prep.espanol)})</span>` : ''}</div>
                    ${ejFr ? `<div style="margin-top: 8px; padding-left: 10px; border-left: 2px solid var(--border-color); font-size: 1rem;"><span class="fr-click">${escapeHtml(ejFr)}</span>${ejEs ? `<br><span style="color: var(--text-secondary); font-size: 0.9em;">${escapeHtml(ejEs)}</span>` : ''}</div>` : ''}
                </li>`;
            }
        });
        html += `</ul>`;
    }
    
    if (Array.isArray(data.colocaciones) && data.colocaciones.length > 0) {
        html += `<h3><span class="material-symbols-outlined" style="vertical-align: middle;">link</span> Colocaciones</h3>
            <ul style="list-style-type: none; padding-left: 0;">`;
        data.colocaciones.forEach(col => {
            if (typeof col === 'string' && cleanDictText(col)) {
                html += `<li style="margin-bottom: 15px; padding: 5px 0;"><span class="fr-click">${esc(col)}</span></li>`;
            } else if (col && cleanDictText(col.frances)) {
                const ejFr = cleanDictText(col.ejemplo_frances);
                const ejEs = cleanDictText(col.ejemplo_espanol);
                html += `<li style="margin-bottom: 15px; padding: 5px 0;">
                    <div><strong class="fr-click" style="font-size: 1.1rem; color: var(--text-primary);">${esc(col.frances)}</strong> ${cleanDictText(col.espanol) ? `<span style="color: var(--text-secondary); font-size: 0.9em;">(${esc(col.espanol)})</span>` : ''}</div>
                    ${ejFr ? `<div style="margin-top: 8px; padding-left: 10px; border-left: 2px solid var(--border-color); font-size: 1rem;"><span class="fr-click">${escapeHtml(ejFr)}</span>${ejEs ? `<br><span style="color: var(--text-secondary); font-size: 0.9em;">${escapeHtml(ejEs)}</span>` : ''}</div>` : ''}
                </li>`;
            }
        });
        html += `</ul>`;
    }

    // Diferencias regionales
    const difReg = cleanDictText(data.diferencias_regionales);
    if (difReg && difReg.toLowerCase() !== 'uso estándar' && difReg.toLowerCase() !== 'n/a') {
        html += `<h3><span class="material-symbols-outlined" style="vertical-align: middle;">public</span> Diferencias Regionales</h3>
        <div class="quebec-note" style="margin-bottom: 15px;">
            <p style="margin: 0; font-size: 1.05rem;">${escapeHtml(difReg)}</p>
        </div>`;
    }

    // Micro-historia
    const mhFr = cleanDictText(data.micro_historia?.frances);
    const mhEs = cleanDictText(data.micro_historia?.espanol);
    if (mhFr || mhEs) {
        html += `<h3><span class="material-symbols-outlined" style="vertical-align: middle;">auto_stories</span> Micro-historia</h3>
        <ul style="list-style-type: none; padding-left: 0;">
            <li style="margin-bottom: 15px; padding: 5px 0;">
                ${mhFr ? `<div style="font-size: 1.05rem; line-height: 1.6;"><span class="fr-click">${escapeHtml(mhFr)}</span></div>` : ''}
                ${mhEs ? `<div style="color: var(--text-secondary); font-size: 0.95em; margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--border-color);">${escapeHtml(mhEs)}</div>` : ''}
            </li>
        </ul>`;
    }

    html += `</div>`;
    return html;
}
