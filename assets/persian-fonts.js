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
  const labels = new Map(groups.flatMap(group => group.options));
  const label = () => labels.get(root.dataset.persianFont).replace(' (default)', '');
  const root = document.documentElement;
  function apply(id) {
    root.dataset.persianFont = labels.has(id) ? id : 'naskh';
    for (const select of document.querySelectorAll('[data-persian-font-picker]')) select.value = root.dataset.persianFont;
    for (const text of document.querySelectorAll('[data-persian-font-name]')) text.textContent = label();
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
    label,
    createPicker(id) {
      const select = document.createElement('select');
      select.id = id;
      select.dataset.persianFontPicker = '';
      for (const group of groups) {
        const optgroup = document.createElement('optgroup');
        optgroup.label = group.label;
        for (const [value, name] of group.options) optgroup.append(new Option(name, value));
        select.append(optgroup);
      }
      select.value = root.dataset.persianFont;
      select.addEventListener('change', () => {
        apply(select.value);
        try { localStorage.setItem(key, root.dataset.persianFont); } catch {}
      });
      return select;
    }
  };
})();

