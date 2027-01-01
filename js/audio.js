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
            utterance.lang = 'fr-CA'; // sin lista de voces (Edge en Android): el sistema elige su voz francesa
        }

        utterance.rate = rate;
        window.speechSynthesis.speak(utterance);
    };

    // Sin esperar a «voiceschanged»: muchos móviles nunca lo envían y el audio no sonaba.
    // Sin lista de voces, utterance.lang basta para que el sistema lea en francés.
    playVoice();
}
window.speakText = speakText;
