/** Filters the list of texts. Without this script the whole list shows. */
const $ = <T extends HTMLElement>(id: string, type: new () => T): T => {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`missing #${id}`);
  return element;
};
const find = $('find', HTMLInputElement);
const kind = $('kind', HTMLSelectElement);
const length = $('length', HTMLSelectElement);
const rows = [...document.querySelectorAll<HTMLTableRowElement>('#texts tbody tr')];

const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}|[’']/gu, '')
    .toLowerCase();
const searchable = rows.map((row) => plain(`${row.textContent} ${row.dataset['words'] ?? ''}`));

function filter(): void {
  const wanted = plain(find.value).split(/\s+/);
  let shown = 0;
  rows.forEach((row, i) => {
    const matches =
      wanted.every((word) => searchable[i]?.includes(word)) &&
      (!kind.value || row.dataset['kind'] === kind.value) &&
      (!length.value || Number(row.dataset['minutes']) <= Number(length.value));
    row.hidden = !matches;
    if (matches) shown++;
  });
  $('found', HTMLElement).textContent =
    shown === rows.length ? `${shown} texts` : `${shown} of ${rows.length}`;
  $('none', HTMLElement).hidden = shown > 0;
  $('texts', HTMLElement).hidden = shown === 0;
}

function remember(): void {
  const query = new URLSearchParams();
  if (find.value.trim()) query.set('find', find.value.trim());
  if (kind.value) query.set('kind', kind.value);
  if (length.value) query.set('length', length.value);
  history.replaceState(null, '', query.size ? `?${query}` : location.pathname);
}

const asked = new URLSearchParams(location.search);
find.value = asked.get('find') ?? '';
for (const [name, menu] of [
  ['kind', kind],
  ['length', length],
] as const) {
  const value = asked.get(name) ?? '';
  if ([...menu.options].some((option) => option.value === value)) menu.value = value;
}
const form = $('filter', HTMLFormElement);
form.addEventListener('input', () => {
  filter();
  remember();
});
form.addEventListener('submit', (event) => event.preventDefault());
form.hidden = false;
filter();
