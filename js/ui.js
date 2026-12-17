// Pequeñas utilidades de interfaz compartidas

// Feedback temporal seguro en botones de acción (evita atascarse en check_circle con doble clic)
export function showButtonFeedback(btn, durationMs = 2000) {
  if (!btn) return;
  if (!btn.dataset.originalHtml) {
    btn.dataset.originalHtml = btn.innerHTML;
  }
  if (btn.dataset.feedbackTimer) {
    clearTimeout(Number(btn.dataset.feedbackTimer));
  }
  btn.innerHTML = '<span class="material-symbols-outlined">check_circle</span>';
  const timerId = setTimeout(() => {
    btn.innerHTML = btn.dataset.originalHtml;
    delete btn.dataset.feedbackTimer;
  }, durationMs);
  btn.dataset.feedbackTimer = String(timerId);
}
