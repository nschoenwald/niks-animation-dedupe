/**
 * Nik's Animation Dedupe
 *
 * Makes sure Automated Animations (A-A) and Boss Loot FX (BLFX) never both animate the same thing.
 * The "priority" setting decides which one plays:
 *
 * - BLFX first: A-A's "AutomatedAnimations-WorkflowStart" hook is vetoed (clonedData.stopWorkflow)
 *   whenever BLFX will play its own animation. BLFX is asked through its own BlfxMacroExecutor class,
 *   loaded from the exact URL BLFX already loaded, so the browser hands back the same module instance.
 * - A-A first: BlfxMacroExecutor's entry points (callMacro, callAoeMacro, callConditionMacro) are
 *   wrapped and return early whenever A-A will play. A-A has no lookup API, so its lookup
 *   (findAnimation.js handleItem + autorec/search.js) and its dnd5e hook rules are mirrored, reading
 *   A-A's live menus through AutomatedAnimations.AutorecManager.getAutorecEntries().
 * - "Priority by name" entries set to None skip both: A-A is vetoed and BLFX returns early, whoever would animate.
 */

import OverridesConfig from './apps/overrides-config.js';
import { AA_ENTRY_PREFIX, normalizeName } from './names.js';

const ID = 'niks-animation-dedupe';
const BLFX = 'boss-loot-assets-premium';
const AA = 'autoanimations';

// BLFX trigger names an Automated Animations workflow can collide with, per A-A entry point.
const ITEM_TRIGGERS = ['afterItemUse', 'postUseActivity', 'afterAttack', 'afterThrown', 'afterDamage', 'createTemplate', 'afterSummon'];

// Mirrors CONDITION_ANIMATIONS in BLFX macros/spell/spellMacro.js (addConditionAnimation).
const BLFX_CONDITIONS = new Set([
  'blinded', 'charmed', 'confused', 'deafened', 'frightened', 'grappled', 'incapacitated',
  'restrained', 'paralyzed', 'petrified', 'poisoned', 'silenced', 'stunned', 'unconscious',
]);

// Adding the characters' animations to Nik's Sequencer's background preparation is switched off for now (14.8.2), the
// code is kept. Set to true to bring it back, together with PREPARATION_ENABLED in Sequencer's preparer.
const BACKGROUND_PREPARATION = false;

let blfx = null; // { BlfxMacroExecutor, TRIGGER_MAP, helpers, animationMap }

const log = (...args) => {
  if (game.settings.get(ID, 'debug')) console.log(`${ID} |`, ...args);
};

/* -------------------------------------------- */
/*  Setup                                       */
/* -------------------------------------------- */

Hooks.once('init', () => {
  game.settings.register(ID, 'enabled', {
    name: 'NAD.Settings.Enabled.Name',
    hint: 'NAD.Settings.Enabled.Hint',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  game.settings.register(ID, 'priority', {
    name: 'NAD.Settings.Priority.Name',
    hint: 'NAD.Settings.Priority.Hint',
    scope: 'world',
    config: true,
    type: String,
    choices: { blfx: 'NAD.Settings.Priority.Blfx', aa: 'NAD.Settings.Priority.AA' },
    default: 'blfx',
  });
  game.settings.register(ID, 'overrides', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
  });
  game.settings.registerMenu(ID, 'overridesMenu', {
    name: 'NAD.Settings.Overrides.Name',
    hint: 'NAD.Settings.Overrides.Hint',
    label: 'NAD.Settings.Overrides.Label',
    icon: 'fa-solid fa-list',
    type: OverridesConfig,
    restricted: true,
  });
  game.settings.register(ID, 'matchMode', {
    name: 'NAD.Settings.MatchMode.Name',
    hint: 'NAD.Settings.MatchMode.Hint',
    scope: 'world',
    config: true,
    type: String,
    choices: { activity: 'NAD.Settings.MatchMode.Activity', trigger: 'NAD.Settings.MatchMode.Trigger' },
    default: 'activity',
  });
  game.settings.register(ID, 'debug', {
    name: 'NAD.Settings.Debug.Name',
    hint: 'NAD.Settings.Debug.Hint',
    scope: 'client',
    config: true,
    type: Boolean,
    default: false,
  });
});

Hooks.once('ready', async () => {
  if (!game.modules.get(BLFX)?.active || !game.modules.get(AA)?.active) return;

  blfx = await loadBlfx();
  if (!blfx) return;

  for (const hook of ['createSetting', 'updateSetting', 'deleteSetting']) Hooks.on(hook, onSettingChange);
  Hooks.on('AutomatedAnimations-WorkflowStart', onWorkflowStart);
  wrapBlfx(blfx.BlfxMacroExecutor);
  fixLineLength(blfx.helpers);
  if (BACKGROUND_PREPARATION) Hooks.on('sequencer.collectSpritesheetFiles', collectSpritesheetFiles);
  game.modules.get(ID).api = {
    blfxWillAnimate, blfxWillAnimateEffect, aaWillAnimate, aaWillAnimateEffect, priorityFor, listDuplicates,
    persistentAnimationPaths,
    oneShotAnimationPaths,
  };
  console.log(`${ID} | Ready.`);
});

const blfxFirst = () => game.settings.get(ID, 'priority') !== 'aa';

/** Choices of a "Priority by name" entry: the module that plays, or neither. */
const OVERRIDE_CHOICES = new Set(['blfx', 'aa', 'none']);

/* -------------------------------------------- */
/*  Per-name priority                           */
/* -------------------------------------------- */

function overrides() {
  const list = game.settings.get(ID, 'overrides');
  return Array.isArray(list) ? list.filter(o => o?.match && OVERRIDE_CHOICES.has(o.priority)) : [];
}


function nameKeys(doc) {
  if (!doc) return [];
  // Weapons: BLFX animates them by base item (e.g. "longsword"), which the duplicate list uses as the key.
  return [doc.name, doc.system?.identifier, doc.system?.type?.baseItem, ...(doc.statuses ?? [])]
    .filter(v => typeof v === 'string' && v).map(normalizeName);
}

/** The label of the A-A Global Menu entry that animates this item or effect, as an override key ("aa:sword"). */
function aaEntryKey(doc) {
  try {
    const found = doc instanceof ActiveEffect ? aaLookup(doc, null, { activeEffect: true })
      : doc instanceof Item ? aaLookup(doc, null) : null;
    return found?.label ? normalizeName(`${AA_ENTRY_PREFIX}${found.label}`) : null;
  } catch {
    return null;
  }
}

/**
 * Which module plays for these documents: the first override matching a document's name,
 * identifier or status, or ("aa:<label>") the A-A Global Menu entry that animates it
 * (documents are checked in the order given), else the global setting.
 * @returns {"blfx"|"aa"|"none"}  "none": neither plays.
 */
export function priorityFor(...docs) {
  const list = overrides();
  const byAAEntry = list.some(o => normalizeName(o.match).startsWith(AA_ENTRY_PREFIX));
  for (const doc of docs) {
    const keys = nameKeys(doc);
    const entryKey = byAAEntry && doc ? aaEntryKey(doc) : null;
    if (entryKey) keys.push(entryKey);
    const hit = keys.length && list.find(o => keys.includes(normalizeName(o.match)));
    if (hit) return hit.priority;
  }
  return game.settings.get(ID, 'priority');
}

/**
 * Import BLFX's executor from the URL BLFX's own module graph used.
 * helperFunctions.js imports bossLootFx.js, so importing from a *different* URL would run BLFX a
 * second time and register its hooks twice. To rule that out, only an already-loaded URL is used.
 */
async function loadBlfx() {
  const suffix = `/modules/${BLFX}/scripts/apps/BlfxMacroExecutor.js`;
  const candidates = [];

  const entry = [...document.querySelectorAll('script[type="module"][src]')]
    .find(s => new URL(s.src, document.baseURI).pathname.endsWith(`/modules/${BLFX}/scripts/bossLootFx.js`));
  if (entry) candidates.push(new URL('./apps/BlfxMacroExecutor.js', new URL(entry.src, document.baseURI)).href);

  for (const r of performance.getEntriesByType('resource')) {
    const url = new URL(r.name);
    if (url.pathname.endsWith(suffix)) candidates.push(url.href);
  }

  const url = candidates[0];
  if (!url) {
    console.warn(`${ID} | Could not find where BLFX was loaded from; doing nothing, so Automated Animations is unaffected.`);
    return null;
  }

  try {
    const [executor, constants] = await Promise.all([
      import(url),
      import(new URL('../constants.js', url).href),
    ]);
    if (typeof executor.BlfxMacroExecutor?.getAutoRecognitionAnimation !== 'function' || !constants.TRIGGER_MAP) {
      throw new Error('BLFX internals have changed (BlfxMacroExecutor / TRIGGER_MAP not found)');
    }
    // Only needed for fixLineLength and the duplicate list; a failure here mustn't turn off the dedupe.
    const helpers = await import(new URL('../helperFunctions.js', url).href).then(m => m.helperData, () => null);
    const animationMap = await import(new URL('../animationMap.js', url).href).then(m => m.ANIMATION_MAP, () => null);
    return { BlfxMacroExecutor: executor.BlfxMacroExecutor, TRIGGER_MAP: constants.TRIGGER_MAP, helpers, animationMap };
  } catch (err) {
    console.warn(`${ID} | Could not read BLFX's animation logic; doing nothing, so Automated Animations is unaffected.`, err);
    return null;
  }
}

/* -------------------------------------------- */
/*  A-A hook                                    */
/* -------------------------------------------- */

function onWorkflowStart(data, animationData) {
  if (!animationData) return; // A-A has nothing to play anyway
  if (!game.settings.get(ID, 'enabled')) return;
  if (!blfxFirst() && !overrides().length) return; // nothing can give BLFX priority

  // A-A awaits these before checking stopWorkflow, which lets the check be async.
  (data.deferrals ??= []).push(
    decide(data)
      .then(skip => {
        if (skip) data.stopWorkflow = true;
        const reason = skip === 'none' ? 'Skipping A-A (set to None):' : 'Skipping A-A (BLFX animates this):';
        log(skip ? reason : 'Allowing A-A:', data.item?.name, data);
      })
      .catch(err => console.warn(`${ID} | Check failed, letting Automated Animations play.`, err))
  );
}

/** @returns {Promise<boolean|"none">} whether to skip A-A; "none" when set to None by name. */
async function decide(data) {
  if (data.activeEffect) {
    const effect = data.item;
    const item = effect.parent instanceof Item ? effect.parent : await originItem(effect);
    const priority = priorityFor(effect, item);
    if (priority === 'none') return 'none';
    if (priority === 'aa') return false;
    return blfxWillAnimateEffect(effect);
  }

  const item = data.item;
  const priority = priorityFor(item);
  if (priority === 'none') return 'none';
  if (priority === 'aa') return false;
  const activity = data.activity ?? null;
  const roll = data.rollAttackHook?.roll;

  let triggers;
  if (game.settings.get(ID, 'matchMode') === 'trigger') {
    if (data.rollAttackHook) triggers = ['afterAttack', 'afterThrown'];
    else if (data.rollDamageHook) triggers = ['afterDamage'];
    else if (data.isTemplate) triggers = ['createTemplate'];
    else if (data.useItemHook) triggers = ['afterItemUse', 'postUseActivity'];
    else if (activity?.type === 'summon') triggers = ['afterSummon'];
    else triggers = ITEM_TRIGGERS;
  } else {
    // An effect the activity applies counts as part of the activity (e.g. Witch Bolt: BLFX animates
    // the bolt through its "Sustained Lightning" effect, not on the attack roll).
    triggers = activity?.effects?.length ? [...ITEM_TRIGGERS, 'afterActiveEffects'] : ITEM_TRIGGERS;
  }

  return blfxWillAnimate(item, activity, triggers, roll);
}

const sameActivityMode = () => game.settings.get(ID, 'matchMode') !== 'trigger';

/* -------------------------------------------- */
/*  BLFX prediction                             */
/* -------------------------------------------- */

/**
 * Would BLFX play something for this item/activity on any of the given triggers?
 * Follows BlfxMacroExecutor.callMacro → executeAutomaticRecognition step by step.
 */
export async function blfxWillAnimate(item, activity, triggers, roll) {
  const X = blfx.BlfxMacroExecutor;
  if (!(item instanceof Item) || !item.isEmbedded) return false; // BLFX ignores unowned items
  if (!game.modules.get('sequencer')?.active) return false;
  if (X.isDnDVersion4() && !activity) return false;

  for (const trigger of triggers) {
    // 1) A custom animation made in the BLFX Animation Editor.
    //    If one exists for the activity, BLFX never falls back to auto-recognition for it.
    const script = X.getMacroScript(item, trigger, activity);
    if (script) {
      if (!activity) return true;
      const flags = foundry.utils.getProperty(item, `flags.${BLFX}`) ?? {};
      const eventType = flags[activity.id]?.eventType ?? flags[activity.name]?.eventType;
      if (blfx.TRIGGER_MAP[eventType] === trigger) return true;
      continue;
    }

    // 2) BLFX auto-recognition.
    if (!X.isAutoRecognitionEnabled(item, trigger, activity)) continue;
    const ar = await X.getAutoRecognitionAnimation({ item, roll, activity, trigger });
    if (!(ar?.macro instanceof Function)) continue; // includes Custom Auto-Rec "blocker" entries
    const only = ar.defaultParams?.playOnlyForActivityType;
    if (only && activity && only !== activity.type) continue;
    return true;
  }
  return false;
}

/**
 * Would BLFX play something for this active effect? (BLFX hooks.js _afterActiveEffect)
 * In "same activity" mode, BLFX animating the effect's activity at any moment counts too.
 */
export async function blfxWillAnimateEffect(effect, { withActivity = sameActivityMode() } = {}) {
  if (!effect) return false;
  const item = await originItem(effect);

  if (!(item instanceof Item)) {
    // Status conditions: BLFX plays its own condition animations if enabled.
    if (!game.settings.get(BLFX, 'blfxConditionAnimation')) return false;
    if (!game.modules.get('sequencer')?.active) return false;
    const condition = effect.statuses?.first?.() ?? slugify(effect.name);
    return BLFX_CONDITIONS.has(condition);
  }

  const activity = await originActivity(item, effect);
  return blfxWillAnimate(item, activity, withActivity ? ['afterActiveEffects', ...ITEM_TRIGGERS] : ['afterActiveEffects']);
}

// Same resolution order as BLFX hooks.js getItem()
async function originItem(effect) {
  if (effect.statuses?.has?.('concentrating')) return null;
  const uuid = effect.system?.origin?.activity ?? effect.system?.origin?.item ?? effect._source?.origin;
  const origin = uuid ? await fromUuid(uuid) : null;
  const source = origin?.parent;
  if (origin?.item instanceof Item) return origin.item;
  if (source instanceof Item) return source;
  if (origin instanceof Item) return origin;
  if (source instanceof Actor) {
    const sourceItem = origin._source?.origin ? await fromUuid(origin._source.origin) : null;
    if (sourceItem instanceof Item) return sourceItem;
    return source.items?.getName(effect.name) ?? null;
  }
  if (source instanceof ActiveEffect) return source.getSource();
  const itemUuid = foundry.utils.getProperty(effect, `flags.${BLFX}.blfxCustom.originItem`);
  const item = itemUuid ? await fromUuid(itemUuid) : null;
  return item instanceof Item ? item : null;
}

// Same resolution order as BLFX hooks.js getActivity()
async function originActivity(item, effect) {
  if (foundry.utils.isNewerVersion(game.system.version, '6.0')) {
    const uuid = effect.system?.origin?.activity;
    if (uuid) return fromUuid(uuid);
  }
  for (const activity of item.system.activities?.contents ?? []) {
    if (activity.effects?.some(e => e.effect?.name === effect.name)) return activity;
  }
  const uuid = foundry.utils.getProperty(effect, `flags.${BLFX}.blfxCustom.originActivity`);
  return uuid ? fromUuid(uuid) : null;
}

// Same as BLFX helperFunctions.slugify
function slugify(input) {
  if (!input) return '';
  return input.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim().split(/\s+/).join('-');
}

/* -------------------------------------------- */
/*  A-A first: wrap BLFX                        */
/* -------------------------------------------- */

// BLFX trigger → the A-A moment that would collide with it.
const MOMENT_OF_TRIGGER = {
  afterAttack: 'attack', afterThrown: 'attack', afterDamage: 'damage',
  afterItemUse: 'use', postUseActivity: 'use',
  createTemplate: 'template', destroyTemplate: 'template', afterSummon: 'summon',
};

/**
 * Wrap BLFX's three entry points. hooks.js calls them as BlfxMacroExecutor.callMacro(...), so
 * replacing the static methods on the shared class reaches every BLFX trigger.
 */
function wrapBlfx(X) {
  for (const name of ['callMacro', 'callAoeMacro', 'callConditionMacro']) {
    const original = X[name];
    if (typeof original !== 'function') {
      console.warn(`${ID} | BLFX ${name} not found; "Automated Animations first" can't skip it.`);
      continue;
    }
    X[name] = async function (args = {}) {
      const priority = game.settings.get(ID, 'enabled') ? priorityFor(args.effect, args.item) : null;
      if (priority === 'none') {
        log('Skipping BLFX (set to None):', args.item?.name ?? args.effect?.name, args.trigger ?? name, args);
        return;
      }
      if (priority === 'aa') {
        try {
          if (aaWillAnimateForBlfx(name, args)) {
            log('Skipping BLFX (A-A animates this):', args.item?.name ?? args.effect?.name, args.trigger ?? name, args);
            return;
          }
        } catch (err) {
          console.warn(`${ID} | Check failed, letting BLFX play.`, err);
        }
      }
      return original.call(this, args);
    };
  }
}

/* -------------------------------------------- */
/*  Duplicate list (Priority by name window)    */
/* -------------------------------------------- */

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
 * (AutorecManager.getAutorecEntries(), searched like A-A does). A row is kept when A-A finds an entry by the same name.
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
    const name = found?.label && rinse(found.label) === rinse(titleCase(key)) ? found.label : titleCase(key);
    byKey.set(key, {
      key, name, source: found?.label ? 'both' : 'blfx', category, categories: [category],
      aa: found?.label ?? '', aaMenu: found?.menu ?? '', blfxTags, aaTags, tags: sortTags([...blfxTags, ...aaTags]),
    });
  };
  if (map) {
    for (const category of DUPLICATE_CATEGORIES) {
      for (const [key, triggers] of Object.entries(map[category] ?? {})) {
        const found = aaLookup({ name: titleCase(key) }, null, { flags: null });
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

/* -------------------------------------------- */
/*  BLFX line length fix                        */
/* -------------------------------------------- */

/**
 * Workaround for a BLFX bug (3.6.1): helperData.getAnimationForRayTemplate swaps "width-XXft" in a
 * line animation for the template's length (10/20/30/60/90) without checking the file exists, e.g.
 * acid breath only has width-30ft, so a 60 ft line asks for a missing asset and nothing plays.
 * If BLFX's pick doesn't exist, use the closest length that does (the line macro stretches the
 * animation to the template anyway), else BLFX's original name. Does nothing once BLFX checks itself.
 */
function fixLineLength(helpers) {
  const original = helpers?.getAnimationForRayTemplate;
  if (typeof original !== 'function') {
    console.warn(`${ID} | BLFX getAnimationForRayTemplate not found; line length fix not applied.`);
    return;
  }
  helpers.getAnimationForRayTemplate = function (animation, templateDocument) {
    const picked = original.call(this, animation, templateDocument);
    try {
      if (typeof picked !== 'string' || picked === animation || hasAsset(picked)) return picked;
      const fallback = closestLength(picked) ?? animation;
      log('BLFX line animation not found, using', fallback, 'instead of', picked);
      return fallback;
    } catch (err) {
      console.warn(`${ID} | Line length check failed, keeping BLFX's pick.`, err);
      return picked;
    }
  };
}

const LINE_LENGTHS = [10, 20, 30, 60, 90];
const hasAsset = name => Boolean(globalThis.Sequencer?.Database?.getEntry(name, { softFail: true }));

function closestLength(name) {
  const wanted = Number(name.match(/width-(\d+)ft/)?.[1]);
  if (!wanted) return null;
  const best = LINE_LENGTHS
    .filter(n => n !== wanted)
    .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted) || b - a) // tie: the longer file
    .map(n => name.replace(/width-\d+ft/, `width-${n}ft`))
    .find(hasAsset);
  return best ?? null;
}

function aaWillAnimateForBlfx(entryPoint, { item, activity, effect, trigger }) {
  if (entryPoint === 'callConditionMacro') return aaWillAnimateEffect(effect);
  // In "same activity" mode an effect counts as part of the activity that applies it, both ways.
  if (trigger === 'afterActiveEffects' || trigger === 'deleteActiveEffects') {
    return aaWillAnimateEffect(effect) || (sameActivityMode() && aaMoments(item, activity).size > 0);
  }

  const moment = MOMENT_OF_TRIGGER[trigger];
  if (!moment) return false; // saving throws, skills, formulas, combat, damage taken: A-A doesn't animate these
  const moments = aaMoments(item, activity);
  if (!sameActivityMode()) return moments.has(moment);
  return moments.size > 0 || (activity?.effects ?? []).some(e => e.effect && aaWillAnimateEffect(e.effect));
}

/* -------------------------------------------- */
/*  A-A prediction                              */
/* -------------------------------------------- */

const aaSetting = key => {
  try { return game.settings.get(AA, key); } catch { return undefined; }
};
const aaOff = () => aaSetting('killAllAnim') === 'off';

/** Would A-A play something for this activity at any moment? */
export function aaWillAnimate(item, activity) {
  return aaMoments(item, activity).size > 0;
}

/**
 * The moments (attack, damage, use, template, summon) at which A-A animates this activity.
 * Mirrors the dnd5e hooks in A-A src/system-support/aa-dnd5e.js and the extra menu checks in its
 * useItem() / summon() handlers.
 */
function aaMoments(item, activity) {
  const moments = new Set();
  if (!(item instanceof Item) || !activity || aaOff()) return moments;
  if (activity.description?.chatFlavor?.includes('[noaa]')) return moments;

  const areaTypes = Object.keys(CONFIG.DND5E?.areaTargetTypes ?? {});
  if (areaTypes.includes(activity.target?.template?.type)) {
    if (aaLookup(item, activity, { isTemplate: true })) moments.add('template');
    return moments;
  }

  const anim = aaLookup(item, activity);
  if (!anim) return moments;
  const playOnDamage = !!aaSetting('playonDamageCore');
  const hasDamage = !!activity.damage?.parts?.length;
  const type = activity.type;

  if (type === 'attack' && !(hasDamage && playOnDamage)) moments.add('attack');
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
  return !!aaLookup(effect, null, { activeEffect: true, flags });
}

/** Mirrors A-A src/system-handlers/findAnimation.js handleItem() (without ammo and PF2e variants). */
export function aaLookup(doc, activity, { isTemplate = false, activeEffect = false, flags } = {}) {
  const name = doc.name ?? doc.label;
  const rinsedName = name ? rinse(name) : 'noitem';
  const docFlags = (flags !== undefined ? flags : aaFlags(doc)) ?? {};
  const activityFlags = activity ? aaFlags(activity) ?? {} : null;
  const autorecDisabled = !!aaSetting('disableAutoRec');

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
function aaFlags(doc) {
  if (!doc) return undefined;
  const source = { document: doc, path: 'flags', key: doc.uuid ?? doc.id };
  Hooks.callAll('aa.flagSource', doc, source);
  const flags = foundry.utils.getProperty(source.document, source.path)?.[AA] ?? doc.flags?.[AA];
  if (!flags || !(Number(flags.version) >= AA_SCHEMA_VERSION)) return undefined;
  return flags;
}

// Mirrors A-A src/autorec/search.js AAAutorecFunctions, except that the menus are sorted once instead of per search:
// with a full Global Menu (1,600 entries) one sort takes about 2 ms, and the background preparation does thousands.
const rinse = name => name?.replace(/\s+/g, '').toLowerCase();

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
function onSettingChange(setting) {
  if (setting?.key?.startsWith(`${AA}.aaAutorec`)) aaMenuCache = null;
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

/* -------------------------------------------- */
/*  Background preparation (Nik's Sequencer)    */
/* -------------------------------------------- */

/*
 * Nik's Sequencer prepares GPU spritesheets of animations in quiet moments, so playing them costs almost no CPU. It asks
 * other modules which files are worth preparing through the "sequencer.collectSpritesheetFiles" hook (on every client,
 * when it builds its list). This adds the animations the characters' items would play, from the module that plays
 * first: looping ones (converted on first use anyway, so preparing them avoids the stall) and, for player characters,
 * one-shot ones (Sequencer only uses a spritesheet for those once it is prepared). Plain Sequencer doesn't call the
 * hook, so then nothing happens. Switched off for now, see BACKGROUND_PREPARATION.
 */

// Higher is prepared first. Sequencer's own list of looping files the world played before uses 0 and below.
const PREPARE_PRIORITY = { own: 30, party: 20, scene: 10, oneShotOwn: 5, oneShotParty: 3 };
// Most NPCs on the viewed scene whose looping animations are added (their one-shots aren't)
const PREPARE_SCENE_ACTORS = 30;
// One-shot animations: each prepared file takes a few MB of browser storage, so their number is capped.
const ONE_SHOT_FILE_LIMIT = 60;
// A path that stands for more files than this (all colours, every distance) is skipped for one-shots.
const ONE_SHOT_FILES_PER_PATH = 8;
// BLFX triggers that can start an animation
const BLFX_TRIGGERS = ['createTemplate', 'afterItemUse', 'postUseActivity', 'afterActiveEffects', 'afterAttack', 'afterDamage'];
// Database paths of BLFX files written into its spell macros, e.g. 'blfx.spell.template.circle.spirit_guardians.1.loop.color1'
const BLFX_PATH = /['"`](blfx\.[\w-]+(?:\.[\w-]+)+)['"`]/g;
// BLFX parameters can name sounds as well; Sequencer only makes spritesheets from videos.
const isBlfxSound = path => path.startsWith('blfx.sound.');
const isLoopPath = path => /\.loop(\.|$)/.test(path);
// Longest stretch of work before the game gets a turn, in ms (a frame at 60 FPS has 16). Longer in a hidden tab, where
// nobody sees a stutter and the browser only wakes the page about once a second.
const SLICE = { visible: 5, hidden: 50 };
// Longest wait for a quiet moment, in ms. Sequencer waits 15 s for the whole list.
const IDLE_TIMEOUT = 100;

/** Resolves when the browser has nothing else to do, or after IDLE_TIMEOUT. */
const quietMoment = () => new Promise(resolve => {
  if (!document.hidden && typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: IDLE_TIMEOUT });
  else setTimeout(resolve, 0);
});

export function collectSpritesheetFiles(collector) {
  if (!blfx) return;
  collector.wait(addActorAnimations(collector));
}

/** The actors whose animations this client is likely to see, with their priority, highest first. */
function actorsToPrepare() {
  /** @type {Map<Actor, number>} */
  const actors = new Map();
  const set = (actor, priority) => {
    if (actor && !(actors.get(actor) >= priority)) actors.set(actor, priority);
  };
  for (const actor of game.actors) {
    if (!actor.hasPlayerOwner) continue;
    const own = !game.user.isGM && actor.testUserPermission(game.user, 'OWNER');
    set(actor, own ? PREPARE_PRIORITY.own : PREPARE_PRIORITY.party);
  }
  set(game.user.character, PREPARE_PRIORITY.own);
  let npcs = 0;
  for (const token of canvas.tokens?.placeables ?? []) {
    if (npcs >= PREPARE_SCENE_ACTORS) break;
    const actor = token.actor;
    if (!actor || actor.hasPlayerOwner || actors.has(actor)) continue;
    set(actor, PREPARE_PRIORITY.scene);
    npcs++;
  }
  return new Map([...actors].sort((a, b) => b[1] - a[1]));
}

async function addActorAnimations(collector) {
  let count = 0;
  // Characters share many animations. Actors come highest priority first, so the first add of a path is the one that counts.
  const loopPaths = new Set();
  const oneShotPaths = new Set();
  const oneShotFiles = new Set();
  await quietMoment();
  let sliceStart = performance.now();
  for (const [actor, priority] of actorsToPrepare()) {
    const oneShotPriority = priority === PREPARE_PRIORITY.own ? PREPARE_PRIORITY.oneShotOwn
      : priority === PREPARE_PRIORITY.party ? PREPARE_PRIORITY.oneShotParty : null;
    for (const item of actor.items) {
      try {
        const { loop, oneShot } = await animationPaths(item);
        for (const path of loop) {
          if (loopPaths.has(path)) continue;
          loopPaths.add(path);
          collector.add(path, priority);
        }
        if (oneShotPriority !== null) {
          for (const path of oneShot) {
            if (oneShotFiles.size >= ONE_SHOT_FILE_LIMIT) break;
            if (oneShotPaths.has(path)) continue;
            oneShotPaths.add(path);
            for (const file of oneShotFilesOf(path)) {
              if (oneShotFiles.size >= ONE_SHOT_FILE_LIMIT) break;
              if (oneShotFiles.has(file)) continue;
              oneShotFiles.add(file);
              collector.add(file, oneShotPriority);
            }
          }
        }
      } catch (err) {
        log('Could not read the animations of', item.name, err);
      }
      count++;
      // Stay out of the way of the game: a few ms at a time, in quiet moments.
      if (performance.now() - sliceStart >= (document.hidden ? SLICE.hidden : SLICE.visible)) {
        await quietMoment();
        sliceStart = performance.now();
      }
    }
  }
  log(`Looked for animations on ${count} items for background preparation (${oneShotFiles.size} one-shot files).`);
}

/**
 * The video files a one-shot path stands for, or none when it stands for too many (random colour, every distance of a
 * ranged attack): preparing all of them would fill the browser's storage for a small gain.
 * @param {string} path   A Sequencer database path or a file path
 * @returns {string[]}
 */
export function oneShotFilesOf(path) {
  if (typeof path !== 'string' || !path) return [];
  if (/\.webm$/i.test(path)) return [path];
  const database = globalThis.Sequencer?.Database;
  if (!database?.entryExists?.(path)) return [];
  const files = (database.getAllFileEntries(path) ?? []).filter(file => typeof file === 'string' && /\.webm$/i.test(file));
  return files.length <= ONE_SHOT_FILES_PER_PATH ? [...new Set(files)] : [];
}

/**
 * The looping (persistent) animations this item would play, as Sequencer database paths or file paths, from the
 * module that plays first for each activity. Both modules' when "Prevent double animations" is off.
 * @param {Item} item
 * @returns {Promise<Set<string>>}
 */
export async function persistentAnimationPaths(item) {
  return (await animationPaths(item)).loop;
}

/**
 * The one-shot animations this item would play (cast, projectile, impact), like persistentAnimationPaths.
 * @param {Item} item
 * @returns {Promise<Set<string>>}
 */
export async function oneShotAnimationPaths(item) {
  return (await animationPaths(item)).oneShot;
}

/**
 * @param {Item} item
 * @returns {Promise<{ loop: Set<string>, oneShot: Set<string> }>}
 */
async function animationPaths(item) {
  const result = { loop: new Set(), oneShot: new Set() };
  if (!(item instanceof Item) || !blfx) return result;
  const dedupe = game.settings.get(ID, 'enabled');
  const winner = priorityFor(item) ?? (blfxFirst() ? 'blfx' : 'aa');
  const merge = paths => {
    paths.loop.forEach(path => result.loop.add(path));
    paths.oneShot.forEach(path => result.oneShot.add(path));
  };

  const activities = item.system.activities?.contents ?? [];
  for (const activity of activities.length ? activities : [null]) {
    const fromBlfx = await blfxPaths(item, activity);
    const fromAA = aaPaths(item, activity);
    let use = [fromBlfx, fromAA];
    if (dedupe) {
      if (winner === 'none') use = [];
      else if (winner === 'blfx') use = (await blfxWillAnimate(item, activity, [...ITEM_TRIGGERS, 'afterActiveEffects'])) ? [fromBlfx] : [fromAA];
      else use = aaMoments(item, activity).size ? [fromAA] : [fromBlfx];
    }
    use.forEach(merge);
  }

  // Effects on the item that A-A animates while they last (its effect menu, usually looping on the token).
  if (!aaOff() && !aaSetting('disableAEAnimations')) {
    for (const effect of item.effects ?? []) {
      if (dedupe && priorityFor(effect, item) === 'none') continue;
      const flags = item.flags?.[AA] ? aaFlags(item) : aaFlags(effect);
      merge(aaEntryPaths(aaLookup(effect, null, { activeEffect: true, flags })));
    }
  }
  return result;
}

/**
 * BLFX's animations for this activity: ANIMATIONn in the auto-recognition parameters (looping with PERSISTn), and the
 * looping database paths in the code of spell macros that set their animations themselves (Spirit Guardians). Other
 * paths in macro code aren't used for one-shots: shared macros list every variant they might pick (an impact for each
 * damage type), and only one of them plays.
 * @returns {Promise<{ loop: string[], oneShot: string[] }>}
 */
async function blfxPaths(item, activity) {
  const X = blfx.BlfxMacroExecutor;
  const loop = new Set();
  const oneShot = new Set();
  if (!item.isEmbedded || (X.isDnDVersion4() && !activity)) return { loop: [], oneShot: [] };
  for (const trigger of BLFX_TRIGGERS) {
    if (!X.isAutoRecognitionEnabled(item, trigger, activity)) continue;
    const ar = await X.getAutoRecognitionAnimation({ item, activity, trigger });
    if (!(ar?.macro instanceof Function)) continue;
    const params = ar.defaultParams ?? {};
    for (const [key, animation] of Object.entries(params)) {
      const n = key.match(/^ANIMATION(\d+)$/)?.[1];
      if (!n || typeof animation !== 'string' || !animation || isBlfxSound(animation)) continue;
      (params[`PERSIST${n}`] === true ? loop : oneShot).add(animation);
    }
    for (const match of String(ar.macro).matchAll(BLFX_PATH)) if (isLoopPath(match[1])) loop.add(match[1]);
  }
  for (const path of loop) oneShot.delete(path);
  return { loop: [...loop], oneShot: [...oneShot] };
}

/** A-A's animations for this activity (or item), found the way A-A finds its animation. */
function aaPaths(item, activity) {
  if (aaOff()) return { loop: [], oneShot: [] };
  const areaTypes = Object.keys(CONFIG.DND5E?.areaTargetTypes ?? {});
  const isTemplate = areaTypes.includes(activity?.target?.template?.type);
  return aaEntryPaths(aaLookup(item, activity, { isTemplate }));
}

/**
 * The animations of an A-A menu entry or item flags. Looping: auras, and primary animations set to persist through
 * Sequencer. One-shot: the other primary animations, and the secondary, source and target animations. Persistent
 * tiles are left out (Sequencer doesn't play them). Presets: "projectile to template" (Fireball) and teleportation.
 * @param {object|false} entry
 * @returns {{ loop: string[], oneShot: string[] }}
 */
function aaEntryPaths(entry) {
  const result = { loop: [], oneShot: [] };
  if (entry?.menu === 'preset') return aaPresetPaths(entry);
  if (!entry?.primary?.video) return result;
  const options = entry.primary.options ?? {};
  const isAura = entry.menu === 'aura' || entry.activeEffectType === 'aura';
  const isTile = options.persistent && ['overheadtile', 'groundtile'].includes(options.persistType);
  const primary = aaVideoPath(entry.primary.video);
  if (primary && !isTile) (isAura || options.persistent ? result.loop : result.oneShot).push(primary);
  for (const part of ['secondary', 'source', 'target']) {
    const path = entry[part]?.enable ? aaVideoPath(entry[part].video, 'static') : null;
    if (path) result.oneShot.push(path);
  }
  return result;
}

/** The animations of an A-A preset, the way its sequences play them. */
function aaPresetPaths(entry) {
  const result = { loop: [], oneShot: [] };
  const d = entry.data ?? {};
  const add = (list, video, section) => {
    const path = aaVideoPath(video, section);
    if (path) list.push(path);
  };
  if (entry.presetType === 'proToTemp') {
    if (d.projectile) add(result.oneShot, d.projectile, 'range');
    if (d.preExplosion?.enable) add(result.oneShot, d.preExplosion, 'static');
    if (d.explosion) add(result.oneShot, d.explosion, 'static');
    const afterImage = d.afterImage?.enable && d.afterImage.customPath;
    if (afterImage) (d.afterImage.options?.persistent ? result.loop : result.oneShot).push(afterImage);
  } else if (entry.presetType === 'teleportation') {
    for (const part of ['start', 'between', 'end']) if (d[part]?.enable) add(result.oneShot, d[part]);
  }
  return result;
}

/** The database path A-A plays for a video selection (or its custom file). */
function aaVideoPath(video, section = video?.dbSection) {
  if (!video) return null;
  const { menuType, animation, variant, color, enableCustom, customPath } = video;
  if (enableCustom && customPath) return customPath;
  if (!section || !menuType || !animation || !variant) return null;
  const path = `autoanimations.${section}.${menuType}.${animation}.${variant}`;
  return !color || color === 'random' ? path : `${path}.${color}`;
}

