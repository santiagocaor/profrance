// Accesibilidad: lectores de pantalla y uso con teclado
// Los iconos de Material Symbols son texto ("content_copy", "close"...): un lector de pantalla
// los leería en voz alta. Se ocultan, y los botones que solo tienen icono toman su nombre del `title`.
function hideDecorativeIcons(root) {
  const icons = root.matches?.('.material-symbols-outlined') ? [root] : [];
  icons.push(...(root.querySelectorAll?.('.material-symbols-outlined') ?? []));
  icons.forEach(icon => {
    if (!icon.matches('button, [role="button"]')) icon.setAttribute('aria-hidden', 'true');
  });
}
hideDecorativeIcons(document.body);
new MutationObserver(mutations => {
  mutations.forEach(m => m.addedNodes.forEach(node => {
    if (node.nodeType === Node.ELEMENT_NODE) hideDecorativeIcons(node);
  }));
}).observe(document.body, { childList: true, subtree: true });

// Elementos que no son <button> pero actúan como botones: alcanzables con Tab y activables con Enter o Espacio
export function makeKeyboardButton(el) {
  el.setAttribute('role', 'button');
  el.tabIndex = 0;
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  if (!(e.target instanceof Element) || !e.target.matches('[role="button"]')) return;
  e.preventDefault();
  e.target.click();
});
