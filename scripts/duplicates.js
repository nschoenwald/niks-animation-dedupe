/** The list in the "Priority by name" window: what BLFX and A-A animate. */

import { aaEntriesByName, aaLookup, rinse } from './aa.js';
import { BLFX_CONDITIONS, blfx } from './blfx.js';
import { AA_ENTRY_PREFIX, normalizeName } from './names.js';

const DUPLICATE_CATEGORIES = ['spell', 'weapon', 'feat', 'consumable', 'equipment', 'custom'];
const titleCase = key => key.replace(/^blfx-/, '').split('-').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');

// What each module animates, as filter tags. BLFX: its triggers; A-A: the Global Menu the entry is in.
const BLFX_TAG_OF_TRIGGER = {
  afterAttack: 'attack', afterThrown: 'attack', afterDamage: 'damage', afterItemUse: 'use', postUseActivity: 'use',
  createTemplate: 'template', afterActiveEffects: 'effect', deleteActiveEffects: 'effect', afterSummon: 'summon',
};
const AA_TAG_OF_MENU = { melee: 'attack', range: 'attack', ontoken: 'use', templatefx: 'template', aura: 'aura', aefx: 'effect', preset: 'preset' };
const TAG_ORDER = ['attack', 'damage', 'use', 'template', 'aura', 'effect', 'summon', 'preset'];
const sortTags = tags => [...new Set(tags)].filter(Boolean).sort((a, b) => TAG_ORDER.indexOf(a) - TAG_ORDER.indexOf(b));

/**
 * Everything both modules animate, for the "Priority by name" window. Built in the world each time it is called,
 * from BLFX's automatic animation list (ANIMATION_MAP.dnd5e: spells and features by identifier, weapons by base item,
 * BLFX items by "blfx-" identifier, plus BLFX's condition animations) and A-A's live Global Menu
 * (AutorecManager.getAutorecEntries(), searched like A-A does). A row is kept when A-A finds an entry by that name
 * (or has an entry, item or effect, whose name is the same apart from apostrophes and slashes).
 * The key is what an override matches (identifier / base item / status); names are BLFX's keys in title case, so
 * A-A's name search runs on English names, as A-A does for English items.
 * One row per key: a key BLFX has in several categories (e.g. "web" as spell and feature) is one override anyway,
 * so its categories and tags are merged.
 *
 * With `single`, the animations only one module has are added: BLFX keys A-A finds no entry for (source "blfx"), and
 * A-A Global Menu entries no BLFX key led to (source "aa", category "aa", key "aa:<label>": A-A matches item names
 * that contain the label, so the override names the entry, see priorityFor).
 * @param {{single?: boolean}} [options]
 * @returns {{key: string, name: string, source: "both"|"blfx"|"aa", category: string, categories: string[],
 *   aa: string, aaMenu: string, blfxTags: string[], aaTags: string[], tags: string[]}[]}
 */
export function listDuplicates({ single = false } = {}) {
  const map = blfx?.animationMap?.dnd5e;
  const byKey = new Map();
  const usedAA = new Set();
  const byName = aaEntriesByName();
  // BLFX's keys have no apostrophes or slashes ("hunters-mark"), so A-A's own search misses "Hunter's Mark".
  const findAA = key => aaLookup({ name: titleCase(key) }, null, { flags: null }) || byName.get(normalizeName(titleCase(key)));
  const push = (key, category, blfxTags, found) => {
    if (found?.label) usedAA.add(rinse(found.label));
    else if (!single) return;
    const row = byKey.get(key);
    if (row) {
      if (!row.categories.includes(category)) row.categories.push(category);
      row.blfxTags = sortTags([...row.blfxTags, ...blfxTags]);
      if (found?.label && row.source === 'blfx') Object.assign(row, { source: 'both', aa: found.label, aaMenu: found.menu ?? '', aaTags: sortTags([AA_TAG_OF_MENU[found.menu]]) });
      row.tags = sortTags([...row.blfxTags, ...row.aaTags]);
      return;
    }
    const aaTags = found?.label ? sortTags([AA_TAG_OF_MENU[found.menu]]) : [];
    blfxTags = sortTags(blfxTags);
    // A-A's spelling when it is the same name ("Arms of Hadar" rather than "Arms Of Hadar").
    const name = found?.label && normalizeName(found.label) === normalizeName(titleCase(key)) ? found.label : titleCase(key);
    byKey.set(key, {
      key, name, source: found?.label ? 'both' : 'blfx', category, categories: [category],
      aa: found?.label ?? '', aaMenu: found?.menu ?? '', blfxTags, aaTags, tags: sortTags([...blfxTags, ...aaTags]),
    });
  };
  if (map) {
    for (const category of DUPLICATE_CATEGORIES) {
      for (const [key, triggers] of Object.entries(map[category] ?? {})) {
        const found = findAA(key);
        push(key, category, Object.keys(triggers ?? {}).map(t => BLFX_TAG_OF_TRIGGER[t]), found);
      }
    }
  }
  for (const key of BLFX_CONDITIONS) {
    const found = aaLookup({ name: titleCase(key) }, null, { activeEffect: true, flags: null });
    push(key, 'condition', ['effect'], found);
  }
  const rows = [...byKey.values()];
  if (!single) return rows;

  // A-A Global Menu entries no BLFX key led to. One row per label; an entry in several menus merges its tags.
  const entries = { ...(globalThis.AutomatedAnimations?.AutorecManager?.getAutorecEntries?.() ?? {}) };
  delete entries.version;
  const aaOnly = new Map();
  for (const [menu, list] of Object.entries(entries)) {
    for (const entry of Array.isArray(list) ? list : []) {
      const label = typeof entry?.label === 'string' ? entry.label.trim() : '';
      if (!label || usedAA.has(rinse(label))) continue;
      const key = `${AA_ENTRY_PREFIX}${label}`;
      const row = aaOnly.get(normalizeName(key));
      const tag = AA_TAG_OF_MENU[entry.menu ?? menu];
      if (row) {
        row.aaTags = row.tags = sortTags([...row.aaTags, tag]);
        continue;
      }
      aaOnly.set(normalizeName(key), {
        key, name: label, source: 'aa', category: 'aa', categories: ['aa'], aa: label, aaMenu: entry.menu ?? menu,
        blfxTags: [], aaTags: sortTags([tag]), tags: sortTags([tag]),
      });
    }
  }
  return [...rows, ...aaOnly.values()];
}
