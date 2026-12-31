(()=>{const buttons=[...document.querySelectorAll('[data-choice]')],query=document.querySelector('#query'),work=[...document.querySelectorAll('.projects article')],skills=[...document.querySelectorAll('.skills>li')];let field='';function apply(){let q=query.value.toLowerCase().trim(),counts=[0,0];[work,skills].forEach((set,i)=>set.forEach(e=>{e.hidden=Boolean((field&&e.dataset.field!==field)||(q&&!e.dataset.search.includes(q)));if(!e.hidden)counts[i]++}));buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.choice===field)));document.querySelector('#status').textContent=`${counts[0]} selected works · ${counts[1]} skills`; }buttons.forEach(b=>b.addEventListener('click',()=>{field=field===b.dataset.choice?'':b.dataset.choice;apply();}));query.addEventListener('input',apply);document.querySelector('#clear').addEventListener('click',()=>{field='';query.value='';apply();query.focus()});apply()})()
;(() => {
  let expandedForPrint = null;
  window.addEventListener('beforeprint', () => {
    if (expandedForPrint) return;
    expandedForPrint = Array.from(document.querySelectorAll('.skills > li:not([hidden]) details:not([open])'));
    expandedForPrint.forEach(item => { item.open = true; });
  });
  window.addEventListener('afterprint', () => {
    expandedForPrint?.forEach(item => { item.open = false; });
    expandedForPrint = null;
  });
})();
