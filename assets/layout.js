/* View preference only; study, backup and cache keys are unchanged. */
(() => {
  'use strict';
  const root = document.documentElement;
  const top = document.querySelector('.top-inner');
  const nav = document.getElementById('nav');
  const search = document.getElementById('search');
  const tools = top.querySelector('.tools');
  const mq = matchMedia('(max-width: 900px), (pointer: coarse) and (max-height: 560px)');
  const key = 'roshan.layout.v1';
  const options = [['auto', 'Automatic'], ['mobile', 'Mobile (compact)'], ['desktop', 'Desktop']];
  let pref = 'auto';
  try { const saved = localStorage.getItem(key); if (options.some(([v]) => v === saved)) pref = saved; } catch {}
  let open = false;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'layout-menu';
  button.textContent = 'Menu';
  button.setAttribute('aria-expanded', 'false');
  top.querySelector('.brand').after(button);
  tools.id = 'layout-tools';
  document.querySelector('.catalog-bar').id = 'layout-curriculum';
  const field = document.createElement('label');
  field.className = 'layout-choice';
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Layout');
  for (const [value, label] of options) select.add(new Option(label, value));
  select.value = pref;
  field.append('Layout ', select);
  tools.append(field);
  function refresh() {
    const mode = pref === 'auto' ? mq.matches ? 'mobile' : 'desktop' : pref;
    root.dataset.layout = mode;
    root.dataset.layoutMenu = open && mode === 'mobile' ? 'open' : 'closed';
    button.setAttribute('aria-expanded', String(root.dataset.layoutMenu === 'open'));
  }
  function reflow() { requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))); }
  button.addEventListener('click', () => { open = !open; refresh(); reflow(); });
  select.addEventListener('change', () => {
    pref = select.value;
    try { localStorage.setItem(key, pref); } catch {}
    open = open && pref !== 'desktop';
    refresh(); reflow();
  });
  mq.addEventListener('change', () => { open = false; refresh(); });
  nav.addEventListener('click', e => {
    if (!e.target.closest('[data-nav]') || !open) return;
    open = false; refresh(); button.focus({preventScroll:true}); reflow();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !open || root.dataset.layout !== 'mobile' || document.querySelector('dialog[open]')) return;
    if (!e.target.closest('.top, .catalog-bar, .wallpaper-controls')) return;
    e.preventDefault(); e.stopPropagation(); open = false; refresh(); button.focus(); reflow();
  }, true);
  search.closest('.search-wrap').id = 'layout-search';
  button.setAttribute('aria-controls', 'nav layout-search layout-tools layout-curriculum');
  refresh();
  window.dispatchEvent(new Event('roshan-layout-ready'));
})();
