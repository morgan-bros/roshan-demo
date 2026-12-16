/* The typeface is a local display preference, independent of study and audio. */
(() => {
  'use strict';
  const key = 'roshan.persian-font.v1';
  const groups = [
    { label: 'Traditional', options: [
      ['naskh', 'Noto Naskh Arabic (default)'], ['amiri', 'Amiri'],
      ['scheherazadenew', 'Scheherazade New'], ['markazitext', 'Markazi Text']
    ] },
    { label: 'Modern', options: [['vazirmatn', 'Vazirmatn'], ['notosansarabic', 'Noto Sans Arabic']] },
    { label: 'Calligraphic practice', options: [['notonastaliqurdu', 'Noto Nastaliq'], ['gulzar', 'Gulzar']] }
  ];
  const ids = new Set(groups.flatMap(group => group.options.map(([id]) => id)));
  const root = document.documentElement;
  function apply(id) {
    root.dataset.persianFont = ids.has(id) ? id : 'naskh';
    const select = document.getElementById('st-persian-font');
    if (select) select.value = root.dataset.persianFont;
  }
  function restore() {
    try { apply(localStorage.getItem(key)); }
    catch { apply('naskh'); }
  }
  restore();
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) restore();
  });
  window.RoshanPersianFonts = {
    groups,
    current: () => root.dataset.persianFont,
    choose(id) {
      apply(id);
      try { localStorage.setItem(key, root.dataset.persianFont); } catch {}
    }
  };
})();

