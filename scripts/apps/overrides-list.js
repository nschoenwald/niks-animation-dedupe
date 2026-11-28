/**
 * DOM helpers for the "Priority by name" window: filtering, bulk changes and reading the choices.
 * No Foundry APIs here, so they can be tested outside Foundry.
 *
 * List rows: `li.nad-row` with `data-key`, `data-categories` and `data-tags` (space separated), `data-search` (lower case)
 * and `data-saved` (saved choice: "", "blfx" or "aa"), holding three radios with a name unique to the row.
 * Free entries: `li.nad-override` with `[name="match"]` and `[name="priority"]`.
 */

export const CHOICE_VALUES = ['', 'blfx', 'aa'];

/** @typedef {{query: string, types: Set<string>, tags: Set<string>, show: "all"|"changed"|"default"|"blfx"|"aa"}} FilterState */

export const emptyFilter = () => ({ query: '', types: new Set(), tags: new Set(), show: 'all' });

export const isFiltered = state => Boolean(state.query.trim() || state.types.size || state.tags.size || state.show !== 'all');

const rows = root => [...root.querySelectorAll('li.nad-row')];

export function rowValue(li) {
  return li.querySelector('input[type="radio"]:checked')?.value ?? '';
}

function setRowValue(li, value) {
  for (const input of li.querySelectorAll('input[type="radio"]')) input.checked = input.value === value;
  markRow(li);
}

/** Reflect a row's choice in classes: non-default and unsaved. */
export function markRow(li) {
  const value = rowValue(li);
  li.classList.toggle('nad-set', value !== '');
  li.classList.toggle('nad-dirty', value !== (li.dataset.saved ?? ''));
}

/**
 * Show only the rows matching the filter: text in name / key / A-A entry / type, any of the chosen types, any of the
 * chosen animation tags, and the choice filter.
 * @param {ParentNode} root
 * @param {FilterState} state
 * @returns {{shown: number, total: number}}
 */
export function applyFilter(root, state) {
  const query = state.query.trim().toLowerCase();
  let shown = 0;
  const all = rows(root);
  for (const li of all) {
    const value = rowValue(li);
    const tags = (li.dataset.tags ?? '').split(' ');
    const categories = (li.dataset.categories ?? '').split(' ');
    const match = (!query || (li.dataset.search ?? '').includes(query))
      && (!state.types.size || categories.some(c => state.types.has(c)))
      && (!state.tags.size || tags.some(t => state.tags.has(t)))
      && (state.show === 'all'
        || (state.show === 'changed' && value !== '')
        || (state.show === 'default' && value === '')
        || state.show === value);
    li.hidden = !match;
    if (match) shown++;
  }
  return { shown, total: all.length };
}

/** Set every row the filter shows to a choice. @returns {number} rows changed */
export function setShown(root, value) {
  if (!CHOICE_VALUES.includes(value)) return 0;
  let changed = 0;
  for (const li of rows(root)) {
    if (li.hidden || rowValue(li) === value) continue;
    setRowValue(li, value);
    changed++;
  }
  return changed;
}

/** Set every row (shown or not) to a choice. */
export function setAll(root, value) {
  for (const li of rows(root)) setRowValue(li, value);
}

/** @returns {{set: number, dirty: number}} rows not on Default, rows that differ from what is saved */
export function countRows(root) {
  let set = 0;
  let dirty = 0;
  for (const li of rows(root)) {
    const value = rowValue(li);
    if (value) set++;
    if (value !== (li.dataset.saved ?? '')) dirty++;
  }
  return { set, dirty };
}

/** List rows that aren't on Default, as override entries. */
export function readListChoices(root) {
  return rows(root)
    .map(li => ({ match: li.dataset.key, priority: rowValue(li) }))
    .filter(o => o.match && (o.priority === 'blfx' || o.priority === 'aa'));
}

/** Free entries with a name, as override entries. */
export function readFreeEntries(root) {
  return [...root.querySelectorAll('li.nad-override')]
    .map(li => ({
      match: li.querySelector('[name="match"]')?.value.trim() ?? '',
      priority: li.querySelector('[name="priority"]')?.value,
    }))
    .filter(o => o.match && (o.priority === 'blfx' || o.priority === 'aa'));
}

/** Everything the window would save. Free entries first: the first matching entry wins. */
export function readOverrides(root) {
  return [...readFreeEntries(root), ...readListChoices(root)];
}
