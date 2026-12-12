const search = document.querySelector<HTMLDetailsElement>('#catalog-search')!;
const form = search.querySelector('form')!;
const query = form.querySelector('input')!;
const scope = form.querySelector('select')!;
const grid = document.querySelector<HTMLElement>('#case-grid')!;
const empty = document.querySelector<HTMLElement>('#case-empty')!;
const count = document.querySelector<HTMLElement>('#case-count')!;
const cards = Array.from(grid.querySelectorAll<HTMLElement>('[data-case-slug]'));
const normalize = (value: string) => value.toLowerCase().replaceAll('ё','е').replaceAll('a','а').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const summaries = cards.map(card => normalize(card.textContent || ''));
let fullText: Map<string,string> | undefined;
let loading = false;

function filter() {
  const words = normalize(query.value).split(' ').filter(Boolean);
  let found = 0;
  for (const [i, card] of cards.entries()) {
    const category = scope.value === 'all' || (scope.value === 'leasing' ? card.dataset.leasing === 'yes' : card.dataset.category === scope.value);
    const text = fullText?.get(card.dataset.caseSlug!) || summaries[i];
    card.hidden = !(category && words.every(word => text.includes(word)));
    if (!card.hidden) found++;
  }
  count.textContent = String(found);
  empty.hidden = found > 0 || loading;
}

async function searchCases() {
  filter();
  if (!normalize(query.value) || fullText || loading) return;
  loading = true;
  empty.hidden = true;
  grid.setAttribute('aria-busy','true');
  try {
    const response = await fetch('/cases/search-index.json', {credentials:'omit'});
    if (!response.ok) return;
    const data: {version: number; items: {slug: string; search: string}[]} = await response.json();
    if (data.version !== 1 || !Array.isArray(data.items)) return;
    const bySlug = new Map(data.items.map(item => [item.slug, normalize(item.search)]));
    if (cards.every(card => bySlug.has(card.dataset.caseSlug!))) {
      fullText = new Map(cards.map((card, i) => [card.dataset.caseSlug!, summaries[i]+' '+bySlug.get(card.dataset.caseSlug!)]));
    }
  } catch { /* Continue searching the visible card text when the network is unavailable. */ }
  finally {
    loading = false;
    grid.removeAttribute('aria-busy');
    filter();
  }
}

function revealTarget() {
  const target = document.getElementById(location.hash.slice(1));
  if (target?.matches('[data-case-slug]') && target.hidden) {
    form.reset();
    filter();
    const url = new URL(location.href);
    url.searchParams.delete('scope');
    url.searchParams.delete('q');
    history.replaceState(history.state, '', url);
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
  }
}

function readUrl() {
  const params = new URLSearchParams(location.search);
  query.value = params.get('q') || '';
  const selected = params.get('scope');
  scope.value = Array.from(scope.options).some(option => option.value === selected) ? selected! : 'all';
  search.open = Boolean(query.value || scope.value !== 'all');
  void searchCases();
  revealTarget();
}

form.addEventListener('input', () => {
  const url = new URL(location.href);
  if (query.value) url.searchParams.set('q',query.value); else url.searchParams.delete('q');
  if (scope.value !== 'all') url.searchParams.set('scope',scope.value); else url.searchParams.delete('scope');
  if (url.hash.startsWith('#case-') && document.getElementById(url.hash.slice(1))?.matches('[data-case-slug]')) url.hash='';
  history.replaceState(history.state,'',url);
  void searchCases();
});
form.addEventListener('submit', event => { event.preventDefault(); void searchCases(); });
document.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !document.body.classList.contains('drawer-on')) {
    event.preventDefault(); search.open = true; query.focus();
  }
});
window.addEventListener('hashchange', revealTarget);
window.addEventListener('popstate', readUrl);
search.hidden = false;
readUrl();
