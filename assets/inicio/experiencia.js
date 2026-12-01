(() => {
  'use strict';
  if (!('IntersectionObserver' in window)) return;

  const chapters = document.querySelector('.stone-chapters');
  const scenes = Array.from(chapters.querySelectorAll('.stone-chapter'));
  const copies = scenes.map(scene => scene.querySelector('.stone-copy'));
  const presentation = matchMedia('(min-width: 900px) and (min-height: 660px) and (prefers-reduced-motion: no-preference)');
  let sceneObserver;

  function selectScene() {
    const middle = window.innerHeight * 0.5;
    let nearest = 0;
    let distance = Infinity;
    copies.forEach((copy, index) => {
      const box = copy.getBoundingClientRect();
      const gap = Math.abs(box.top + box.height / 2 - middle);
      if (gap < distance) {
        nearest = index;
        distance = gap;
      }
    });
    scenes.forEach((scene, index) => scene.toggleAttribute('data-current', index === nearest));
  }

  function setPresentation() {
    if (sceneObserver) sceneObserver.disconnect();
    chapters.toggleAttribute('data-staged', presentation.matches);
    if (!presentation.matches) return;
    selectScene();
    // A faixa estreita no centro reage à rolagem nos dois sentidos.
    const inset = Math.floor((window.innerHeight - 4) / 2);
    sceneObserver = new IntersectionObserver(selectScene, { rootMargin: '-' + inset + 'px 0px' });
    copies.forEach(copy => sceneObserver.observe(copy));
  }
  setPresentation();
  presentation.addEventListener('change', setPresentation);
  let resizeFrame = 0;
  window.addEventListener('resize', () => {
    if (!presentation.matches || resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      setPresentation();
    });
  });

  const story = document.querySelector('.stone-story');
  const storyObserver = new IntersectionObserver(([entry]) => {
    document.body.toggleAttribute('data-reading-stone', entry.isIntersecting);
  });
  storyObserver.observe(story);

  const bar = document.querySelector('.gs-mobile-leadbar');
  const heroActions = document.querySelector('.hero-ctas');
  const quoteButton = document.querySelector('#granilar-quote button[type="submit"]');
  const smallScreen = matchMedia('(max-width: 760px)');
  let pastHero = false;
  let quoteVisible = false;
  function updateBar() {
    const editing = document.activeElement.matches('input, select, textarea');
    bar.hidden = smallScreen.matches && (!pastHero || quoteVisible || editing);
  }
  const actionsObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.target === heroActions) pastHero = entry.boundingClientRect.bottom <= 0;
      if (entry.target === quoteButton) quoteVisible = entry.isIntersecting;
    }
    updateBar();
  });
  actionsObserver.observe(heroActions);
  actionsObserver.observe(quoteButton);
  document.addEventListener('focusin', updateBar);
  document.addEventListener('focusout', () => requestAnimationFrame(updateBar));
  smallScreen.addEventListener('change', updateBar);
  updateBar();
})();
