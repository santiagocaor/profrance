// Lectura en voz alta con la síntesis de voz del navegador (voz francesa si la hay)

import { pickFrenchVoice, getPreferredVoiceName } from './voices.js';

let audioRate = 0.9;

/** Velocidad de lectura por defecto (botones de velocidad de la barra de resultados) */
export function setAudioRate(rate) {
  audioRate = rate;
}

// --- HELPER AUDIO & PARSER FUNCTIONS ---
export function speakText(text, customRate = null) {
    if (!window.speechSynthesis || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const rate = typeof customRate === 'number'
        ? customRate
        : audioRate;
    
    const playVoice = () => {
        const voices = window.speechSynthesis.getVoices();
        const bestVoice = pickFrenchVoice(voices, getPreferredVoiceName());
        if (bestVoice) {
            utterance.voice = bestVoice;
            utterance.lang = bestVoice.lang;
        } else {
            utterance.lang = 'fr-CA';
        }

        utterance.rate = rate;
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
window.speakText = speakText;
