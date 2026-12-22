/** "Priority" and "Priority by name": which module is to play for a document. */

import { aaAnimation, aaFlags, placesTemplate } from './aa.js';
import { blfxKey } from './blfx.js';
import { AA, ID } from './constants.js';
import { AA_ENTRY_PREFIX, normalizeName } from './names.js';

/** Choices of a "Priority by name" entry: the module that plays, or neither. */
const OVERRIDE_CHOICES = new Set(['blfx', 'aa', 'none']);

function overrides() {
  const list = game.settings.get(ID, 'overrides');
  return Array.isArray(list) ? list.filter(o => o?.match && OVERRIDE_CHOICES.has(o.priority)) : [];
}

function nameKeys(doc) {
  if (!doc) return [];
  // blfxKey: the key the duplicate list uses. Weapons by base item (e.g. "longsword"), items whose identifier BLFX
  // doesn't know by BLFX's own slug of their name.
  return [doc.name, doc.system?.identifier, doc.system?.type?.baseItem, doc instanceof Item ? blfxKey(doc) : null, ...(doc.statuses ?? [])]
    .filter(v => typeof v === 'string' && v).map(normalizeName);
}

/** The label of the A-A Global Menu entry that animates this item or effect, as an override key ("aa:sword"). */
function aaEntryKey(doc, { activity = null, ammo = null } = {}) {
  try {
    let found = null;
    if (doc instanceof ActiveEffect) {
      const flags = doc.parent instanceof Item && doc.parent.flags?.[AA] ? aaFlags(doc.parent) : aaFlags(doc);
      found = aaAnimation(doc, null, { activeEffect: true, flags });
    } else if (doc instanceof Item) found = aaAnimation(doc, activity, { isTemplate: placesTemplate(activity), ammo });
    // Animations set on the item itself aren't Global Menu entries.
    return found?.label && !found.isCustomized ? normalizeName(`${AA_ENTRY_PREFIX}${found.label}`) : null;
  } catch {
    return null;
  }
}

/**
 * Which module plays for these documents: the first override matching a document's name, identifier or status, or
 * ("aa:<label>") the A-A Global Menu entry that animates it (documents are checked in the order given), else the
 * global setting.
 * @param {(Item|ActiveEffect|object|null|undefined)[]} docs
 * @param {{activity?: object|null, ammo?: Item|null}} [context]  A-A may find its entry by the activity's name or the
 *   ammunition, so an "aa:" override needs them.
 * @returns {"blfx"|"aa"|"none"}  "none": neither plays.
 */
export function priorityOf(docs, context) {
  const list = overrides();
  if (list.length) {
    const byAAEntry = list.some(o => normalizeName(o.match).startsWith(AA_ENTRY_PREFIX));
    for (const doc of docs) {
      const keys = nameKeys(doc);
      const entryKey = byAAEntry && doc ? aaEntryKey(doc, context) : null;
      if (entryKey) keys.push(entryKey);
      const hit = keys.length && list.find(o => keys.includes(normalizeName(o.match)));
      if (hit) return hit.priority;
    }
  }
  return game.settings.get(ID, 'priority') === 'aa' ? 'aa' : 'blfx';
}

/** priorityOf for documents alone (module API). */
export const priorityFor = (...docs) => priorityOf(docs);
