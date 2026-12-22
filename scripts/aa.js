/**
 * Automated Animations (A-A): predicting what it will play.
 *
 * A-A has no lookup API, so its lookup (findAnimation.js handleItem + autorec/search.js) and its dnd5e hook rules are
 * mirrored, reading A-A's live menus through AutomatedAnimations.AutorecManager.getAutorecEntries(). Whether A-A *may*
 * play (priority) is decided in decision.js.
 */

import { AA } from './constants.js';
import { normalizeName } from './names.js';

export const aaSetting = key => {
  try { return game.settings.get(AA, key); } catch { return undefined; }
};
export const aaOff = () => aaSetting('killAllAnim') === 'off';

/** Would A-A play something for this activity at any moment? */
export function aaWillAnimate(item, activity) {
  return aaMoments(item, activity).size > 0;
}

/** Does the activity place a template? A-A then animates the template only. */
export const placesTemplate = activity => Object.keys(CONFIG.DND5E?.areaTargetTypes ?? {}).includes(activity?.target?.template?.type);

/**
 * The ammunition A-A gets with an attack (dnd5e's ammoUpdate: none for returning ammunition, the weapon itself when
 * thrown). Before the attack roll, what the last attack used, which is also what dnd5e preselects.
 */
export function ammoOf(item, activity, roll) {
  if (!item || activity?.type !== 'attack') return null;
  const options = roll?.options ?? item.flags?.dnd5e?.last?.[activity.id];
  const ammo = options?.ammunition ? item.parent?.items?.get?.(options.ammunition)
    : options?.attackMode?.startsWith('thrown') ? item : null;
  return !ammo || ammo.system?.properties?.has?.('ret') ? null : ammo;
}

/**
 * The entry (or item flags) A-A animates this with, or false. Unlike aaLookup, also false when A-A finds an entry but
 * then refuses to play it for this type of document ("Excluded type", src/router/traffic-cop.js).
 */
export function aaAnimation(doc, activity, options = {}) {
  const found = aaLookup(doc, activity, options);
  const excluded = found && found.advanced?.excludedType;
  if (!excluded?.enabled || !excluded.path || !excluded.property) return found;
  const value = foundry.utils.getProperty(options.ammo ?? doc, excluded.path);
  return typeof value === 'string' && rinse(value) === rinse(excluded.property) ? false : found;
}

/**
 * The moments (attack, damage, use, template, summon) at which A-A animates this activity.
 * Mirrors the dnd5e hooks in A-A src/system-support/aa-dnd5e.js and the extra menu checks in its
 * useItem() / summon() handlers. Only the attack looks at the ammunition.
 */
export function aaMoments(item, activity, roll) {
  const moments = new Set();
  if (!(item instanceof Item) || !activity || aaOff()) return moments;
  if (activity.description?.chatFlavor?.includes('[noaa]')) return moments;

  if (placesTemplate(activity)) {
    if (aaAnimation(item, activity, { isTemplate: true })) moments.add('template');
    return moments;
  }

  const playOnDamage = !!aaSetting('playonDamageCore');
  const hasDamage = !!activity.damage?.parts?.length;
  const type = activity.type;
  if (type === 'attack' && !(hasDamage && playOnDamage)
    && aaAnimation(item, activity, { ammo: ammoOf(item, activity, roll) })) moments.add('attack');

  const anim = aaAnimation(item, activity);
  if (!anim) return moments;
  if ((hasDamage || type === 'heal') && (type !== 'attack' || playOnDamage)) moments.add('damage');
  if (!hasDamage && type !== 'heal' && !(type === 'summon' && anim.menu === 'range')) moments.add('use');
  if (type === 'summon' && anim.menu === 'range') moments.add('summon');
  return moments;
}

/** Would A-A play an effect animation for this active effect? (A-A active-effects/handleActiveEffects.js) */
export function aaWillAnimateEffect(effect) {
  if (!effect || effect.disabled || aaOff() || aaSetting('disableAEAnimations')) return false;
  // On creation A-A copies the flags of the item the effect sits on onto the effect.
  const flags = effect.parent instanceof Item && effect.parent.flags?.[AA] ? aaFlags(effect.parent) : aaFlags(effect);
  return !!aaAnimation(effect, null, { activeEffect: true, flags });
}

/** Mirrors A-A src/system-handlers/findAnimation.js handleItem() (without PF2e variants). */
export function aaLookup(doc, activity, { isTemplate = false, activeEffect = false, flags, ammo = null } = {}) {
  const name = doc.name ?? doc.label;
  const rinsedName = name ? rinse(name) : 'noitem';
  const docFlags = (flags !== undefined ? flags : aaFlags(doc)) ?? {};
  const activityFlags = activity ? aaFlags(activity) ?? {} : null;
  const autorecDisabled = !!aaSetting('disableAutoRec');

  // Ammunition comes first, even when animations are turned off on the weapon.
  if (ammo) {
    const ammoFlags = aaFlags(ammo) ?? { isEnabled: true };
    if (ammoFlags.isEnabled) {
      if (ammoFlags.isCustomized) return ammoFlags;
      const found = !autorecDisabled && menuSearch(aaMenus().items, rinse(ammo.name), ammo.name);
      if (found) return found;
    }
  }

  if (activityFlags && (activityFlags.killAnim || activityFlags.isEnabled === false)) return false;
  if (docFlags.killAnim || docFlags.isEnabled === false) return false;

  if (activeEffect) {
    if (docFlags.isCustomized) return docFlags;
    return autorecDisabled ? false : menuSearch(aaMenus().aefx, rinsedName, name);
  }

  if (activityFlags?.isCustomized) return activityFlags;
  if (docFlags.isCustomized) return docFlags;
  if (autorecDisabled) return false;

  const overrideNames = activity?.name && !['heal', 'summon'].includes(activity.name.trim()) ? [activity.name] : [];
  let found = false;
  for (const n of [...overrideNames, name]) {
    found = menuSearch(aaMenus().items, rinse(n), n);
    if (found) break;
  }
  if (found && isTemplate && ['range', 'melee', 'ontoken'].includes(found.menu)) {
    found = menuSearch(aaMenus().templatefx, rinsedName, name);
  }
  return found;
}

// Mirrors A-A src/autorec/flags.js getFlags() (SCHEMA_VERSION 5 in src/data/entries.js)
const AA_SCHEMA_VERSION = 5;
export function aaFlags(doc) {
  if (!doc) return undefined;
  const source = { document: doc, path: 'flags', key: doc.uuid ?? doc.id };
  Hooks.callAll('aa.flagSource', doc, source);
  const flags = foundry.utils.getProperty(source.document, source.path)?.[AA] ?? doc.flags?.[AA];
  if (!flags || !(Number(flags.version) >= AA_SCHEMA_VERSION)) return undefined;
  return flags;
}

// Mirrors A-A src/autorec/search.js AAAutorecFunctions, except that the menus are sorted once instead of per search:
// with a full Global Menu (1,600 entries) one sort takes about 2 ms, and the background preparation does thousands.
export const rinse = name => name?.replace(/\s+/g, '').toLowerCase();

/** @typedef {{entry: object, rinsed: string, excluded: string[]}} PreparedEntry */
/** @typedef {{exact: PreparedEntry[], best: PreparedEntry[]}} PreparedMenu  Longest label first */

/** @type {{items: PreparedMenu, templatefx: PreparedMenu, aefx: PreparedMenu}|null} */
let aaMenuCache = null;

/** A-A's Global Menu, ready to search: every item menu together, and the template and effect menus alone. */
function aaMenus() {
  if (aaMenuCache) return aaMenuCache;
  const entries = globalThis.AutomatedAnimations?.AutorecManager?.getAutorecEntries?.();
  const { version, aefx, ...items } = entries ?? {};
  const menus = { items: prepareMenu(items), templatefx: prepareMenu(items.templatefx), aefx: prepareMenu(aefx) };
  if (entries) aaMenuCache = menus; // not while A-A isn't ready yet
  return menus;
}

/** A-A keeps its Global Menu in the world settings "aaAutorec-<menu>". */
export function onSettingChange(setting) {
  if (setting?.key?.startsWith(`${AA}.aaAutorec`)) aaMenuCache = null;
}

/** Global Menu entries by normalized label ("hunters-mark"), item menus before effects: for BLFX keys, which drop apostrophes. */
export function aaEntriesByName() {
  const { items, aefx } = aaMenus();
  const byName = new Map();
  for (const { entry } of [...items.exact, ...items.best, ...aefx.exact, ...aefx.best]) {
    const name = normalizeName(entry.label);
    if (!byName.has(name)) byName.set(name, entry);
  }
  return byName;
}

function prepareMenu(menu) {
  const prepared = (Array.isArray(menu) ? menu : Object.values(menu ?? {}).flat())
    .filter(entry => entry?.label)
    .map(entry => ({
      entry,
      rinsed: rinse(entry.label),
      excluded: (entry.advanced?.excludedTerms ?? []).filter(Boolean).map(rinse),
    }))
    .sort((a, b) => b.rinsed.length - a.rinsed.length);
  return {
    exact: prepared.filter(p => p.entry.advanced?.exactMatch),
    best: prepared.filter(p => !p.entry.advanced?.exactMatch),
  };
}

function menuSearch(menu, rinsedName, trueName) {
  if (!rinsedName) return false;
  const found = menu.exact.find(p => p.entry.label === trueName)
    ?? menu.best.find(p => rinsedName.includes(p.rinsed) && !p.excluded.some(term => rinsedName.includes(term)));
  return found?.entry ?? false;
}
