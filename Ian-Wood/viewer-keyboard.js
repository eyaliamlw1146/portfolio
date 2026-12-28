(() => {
  'use strict';

  const INPUT_SELECTOR = 'input, select, textarea, [contenteditable], audio, video';
  const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

  function isInputOrModifier(event) {
    if (!event) return false;
    if (event.altKey || event.ctrlKey || event.metaKey) return true;
    const target = event.target;
    return target instanceof Element && Boolean(target.closest(INPUT_SELECTOR));
  }

  function bindZoomPan(dialog, viewport, options) {
    if (!dialog || !viewport) return;
    const opts = options || {};
    const step = typeof opts.step === 'number' && opts.step > 0 ? opts.step : 100;
    const isZoomed = typeof opts.isZoomed === 'function' ? opts.isZoomed : () => false;

    viewport.tabIndex = 0;
    viewport.setAttribute('role', 'region');
    if (opts.label) viewport.setAttribute('aria-label', opts.label);

    dialog.addEventListener('keydown', (event) => {
      if (isInputOrModifier(event)) return;
      if (!ARROWS.has(event.key) || !isZoomed()) return;
      event.preventDefault();
      event.stopPropagation();
      const dx = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0;
      const dy = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0;
      viewport.scrollBy(dx, dy);
    });
  }

  window.iwViewerKeyboard = { isInputOrModifier, bindZoomPan };
  window.iwIsViewerInputOrModifier = isInputOrModifier;
  window.iwBindZoomPan = bindZoomPan;
})();
