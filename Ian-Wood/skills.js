(() => {
  'use strict';
  const input = document.getElementById('skill-search');
  const category = document.getElementById('skill-category');
  const groups = [...document.querySelectorAll('.group')];
  const result = document.getElementById('result-count');
  const empty = document.getElementById('empty');
  const expand = document.getElementById('expand');
  const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const rows = groups.map(group => ({
    group, skills: [...group.querySelectorAll('.skill')].map(el => ({el, search: normalize(el.dataset.search)}))
  }));
  const total = rows.reduce((sum, row) => sum + row.skills.length, 0);
  const params = new URLSearchParams(location.search);
  input.value = (params.get('q') || '').slice(0, 400);
  const requested = params.get('category') || '';
  if ([...category.options].some(o => o.value === requested)) category.value = requested;
  function updateExpand() {
    const visible = groups.filter(g => !g.hidden);
    const allOpen = visible.length > 0 && visible.every(g => g.open);
    expand.textContent = allOpen ? 'Collapse all fields' : 'Expand all fields';
    expand.setAttribute('aria-expanded', String(allOpen));
  }
  function filter(openMatches = true) {
    const terms = normalize(input.value).split(/\s+/).filter(Boolean);
    const active = terms.length > 0 || Boolean(category.value);
    let count = 0, fields = 0;
    for (const row of rows) {
      const included = !category.value || row.group.dataset.category === category.value;
      let n = 0;
      for (const skill of row.skills) {
        const visible = included && terms.every(term => skill.search.includes(term));
        skill.el.hidden = !visible;
        if (visible) n++;
      }
      row.group.hidden = n === 0;
      row.group.querySelector('.count').textContent = String(n);
      if (n) fields++;
      count += n;
      if (openMatches) row.group.open = active && n > 0;
    }
    result.textContent = active ? `${count} of ${total} skills · ${fields} matching field${fields === 1 ? '' : 's'}` : `${total} skills across ${rows.length} fields`;
    empty.hidden = count !== 0;
    expand.hidden = count === 0;
    updateExpand();
  }
  input.addEventListener('input', () => filter());
  category.addEventListener('change', () => filter());
  document.getElementById('clear').addEventListener('click', () => {
    input.value = ''; category.value = ''; filter(); input.focus();
    history.replaceState(null, '', location.pathname);
  });
  expand.addEventListener('click', () => {
    const visible = groups.filter(g => !g.hidden);
    const open = !visible.every(g => g.open);
    for (const group of visible) group.open = open;
    updateExpand();
  });
  groups.forEach(g => g.addEventListener('toggle', updateExpand));
  let prePrintState = null;
  addEventListener('beforeprint', () => {
    if (!prePrintState) prePrintState = groups.map(g => g.open);
    for (const group of groups) {
      if (!group.hidden) group.open = true;
    }
    updateExpand();
  });
  addEventListener('afterprint', () => {
    if (!prePrintState) return;
    groups.forEach((g, i) => { g.open = prePrintState[i]; });
    prePrintState = null;
    updateExpand();
  });
  function showTarget() {
    if (!location.hash) return;
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const el = document.getElementById(id);
    if (!el || !el.matches('.skill,.group')) return;
    if (el.hidden || el.closest('.group')?.hidden) {
      input.value = ''; category.value = ''; filter();
    }
    const group = el.closest('.group');
    if (group) group.open = true;
    el.open = true;
    el.scrollIntoView({block:'start'});
  }
  filter();
  showTarget();
  addEventListener('hashchange', showTarget);
})();
