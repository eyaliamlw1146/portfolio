(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  if (reduced.matches || !Element.prototype.animate) return;
  const running = new Set();
  function play(node, frames, options) {
    const effect = node.animate(frames, options);
    running.add(effect);
    effect.onfinish = effect.oncancel = () => running.delete(effect);
  }
  document.querySelectorAll('.hero .eyebrow,.hero h1,.hero p').forEach((node, i) => {
    play(node, [{translate:'0 18px',opacity:0},{translate:'0 0',opacity:1}],
      {duration:850,delay:130*i,easing:'cubic-bezier(.16,1,.3,1)',fill:'backwards'});
  });
  if (!window.IntersectionObserver) return;
  const observer = new IntersectionObserver(entries => {
    for (const {target,isIntersecting} of entries) {
      if (!isIntersecting || reduced.matches) continue;
      observer.unobserve(target);
      play(target,[{translate:'0 12px',opacity:.65},{translate:'0 0',opacity:1}],
        {duration:650,easing:'cubic-bezier(.22,.61,.36,1)'});
      if (target.matches('.plate,.endorsement') && 'pseudoElement' in KeyframeEffect.prototype) {
        play(target,[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],
          {duration:650,pseudoElement:'::before'});
      }
    }
  },{threshold:.15});
  document.querySelectorAll('.plate,.endorsement,.edition').forEach(el=>observer.observe(el));
  reduced.addEventListener?.('change', () => {
    if (reduced.matches) {
      observer.disconnect();
      running.forEach(effect => effect.cancel());
    }
  });
})();
