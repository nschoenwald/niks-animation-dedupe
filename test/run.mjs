// End-to-end check outside Foundry:
//   real BLFX module graph  +  real A-A AAHandler.make()  +  this module's scripts/main.js
// Foundry globals are faked just enough for those files to load and run.
//
//   node --preserve-symlinks --import ./test/register.mjs test/run.mjs
//
// Paths can be overridden with BLFX_DIR and AA_DIR.
import { pathToFileURL, fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import process from 'node:process';

const BLFX_SRC = process.env.BLFX_DIR ?? path.join(os.homedir(), 'Downloads/boss-loot-assets-premium');
// Serve BLFX from a Foundry-like path (.../modules/boss-loot-assets-premium/), as the browser would.
// Needs node --preserve-symlinks so module URLs keep this path.
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'dedupe-data-'));
fs.mkdirSync(path.join(DATA, 'modules'));
fs.symlinkSync(BLFX_SRC, path.join(DATA, 'modules/boss-loot-assets-premium'));
const BLFX_DIR = path.join(DATA, 'modules/boss-loot-assets-premium');
// A-A source: the autoanimations repo next to this one in the Github folder.
const AA_DIR = process.env.AA_DIR ?? fileURLToPath(new URL('../../autoanimations/', import.meta.url));
const BLFX_ENTRY = pathToFileURL(path.join(BLFX_DIR, 'scripts/bossLootFx.js')).href;

/* ---------------- fake Foundry ---------------- */

// Anything not explicitly faked resolves to a harmless callable/constructible stub.
const stub = () =>
  new Proxy(function () {}, {
    get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'prototype' ? t.prototype : k === 'then' ? undefined : stub()),
    apply: () => stub(),
    construct: () => stub(),
  });

const hooks = {};
let blfxInitCount = 0;
globalThis.Hooks = {
  on: (n, fn) => ((hooks[n] ??= []).push(fn), 1),
  once: (n, fn) => {
    if (n === 'init' && new Error().stack.includes('bossLootFx.js')) blfxInitCount++;
    (hooks[n] ??= []).push(fn);
    return 1;
  },
  off: () => {},
  call: (n, ...a) => (hooks[n] ?? []).every(fn => fn(...a) !== false),
  callAll: (n, ...a) => ((hooks[n] ?? []).forEach(fn => fn(...a)), true),
};

const getProperty = (o, k) => k.split('.').reduce((v, p) => v?.[p], o);
const isNewerVersion = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
};
globalThis.foundry = new Proxy(
  {
    utils: {
      getProperty,
      hasProperty: (o, k) => getProperty(o, k) !== undefined,
      setProperty: (o, k, v) => { const ps = k.split('.'); const last = ps.pop(); ps.reduce((x, p) => (x[p] ??= {}), o)[last] = v; },
      isNewerVersion,
      deepClone: o => (o && typeof o === 'object' ? (Array.isArray(o) ? o.map(x => foundry.utils.deepClone(x)) : Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v instanceof Item || v instanceof ActiveEffect ? v : foundry.utils.deepClone(v)]))) : o),
      mergeObject: (a, b) => ({ ...a, ...b }),
      isEmpty: o => !o || Object.keys(o).length === 0,
      randomID: () => Math.random().toString(36).slice(2),
    },
  },
  { get: (t, k) => (k in t ? t[k] : stub()) }
);

class Item { constructor(d) { Object.assign(this, d); this.flags ??= {}; } get isEmbedded() { return !!this.parent; } }
class Actor { constructor(d) { Object.assign(this, d); } }
class ActiveEffect { constructor(d) { Object.assign(this, d); } }
Object.assign(globalThis, { Item, Actor, ActiveEffect, CONFIG: { Item: { documentClass: Item }, DND5E: { areaTargetTypes: { cone: {}, cube: {}, cylinder: {}, line: {}, radius: {}, sphere: {}, square: {}, wall: {} } } } });

// A-A's global menus: the real Global Menu export, as AutomatedAnimations.AutorecManager returns them.
const AA_MENU = process.env.AA_MENU ?? path.join(os.homedir(), 'Downloads/fvtt-AutomatedAnimations-GlobalMenu-dnd5e-full.json');
const aaMenus = JSON.parse(fs.readFileSync(AA_MENU, 'utf8'));
globalThis.AutomatedAnimations = { AutorecManager: { getAutorecEntries: () => structuredClone(aaMenus) } };
for (const name of ['Application', 'FormApplication', 'Dialog', 'Sequence', 'Sequencer', 'canvas', 'ui', 'Token', 'TokenDocument', 'ChatMessage', 'Roll', 'Macro', 'socketlib', 'TextEditor', 'Handlebars', 'loadTemplates'])
  globalThis[name] ??= stub();

const settings = new Map(Object.entries({
  'boss-loot-assets-premium.blfxAutoRecognition': true,
  'boss-loot-assets-premium.blfxConditionAnimation': true,
  'boss-loot-assets-premium.blfxCustomAutoRecognition': {},
  'autoanimations.killAllAnim': 'on',
  'autoanimations.playonDamageCore': false,
  'autoanimations.disableAutoRec': false,
  'autoanimations.disableAEAnimations': false,
  'niks-animation-dedupe.priority': 'blfx',
  'niks-animation-dedupe.enabled': true,
  'niks-animation-dedupe.matchMode': 'activity',
  'niks-animation-dedupe.debug': false,
  'niks-animation-dedupe.overrides': [],
}));
const active = new Set(['boss-loot-assets-premium', 'autoanimations', 'sequencer', 'niks-animation-dedupe']);
const modules = new Map([...active].map(id => [id, { id, active: true }]));
globalThis.game = {
  system: { id: 'dnd5e', version: '5.1.0' },
  version: '14.370',
  user: { id: 'u1', isGM: true },
  i18n: { localize: s => s, format: s => s },
  settings: { get: (m, k) => settings.get(`${m}.${k}`), register: () => {}, registerMenu: () => {}, set: async (m, k, v) => settings.set(`${m}.${k}`, v) },
  modules: { get: id => modules.get(id) },
};
const uuids = new Map();
globalThis.fromUuid = async u => uuids.get(u) ?? null;
globalThis.fromUuidSync = u => uuids.get(u) ?? null;

// Pretend the page loaded BLFX as Foundry does: <script type="module" src=".../bossLootFx.js">
globalThis.document = {
  baseURI: pathToFileURL(BLFX_DIR + '/').href,
  querySelectorAll: () => [{ src: BLFX_ENTRY }],
};

/* ---------------- load everything ---------------- */

await import(BLFX_ENTRY); // BLFX itself, as Foundry would
// Replace BLFX's entry points with spies (same module instance this module wraps later).
const { BlfxMacroExecutor: X } = await import(new URL('./apps/BlfxMacroExecutor.js', BLFX_ENTRY).href);
const blfxCalls = [];
for (const name of ['callMacro', 'callAoeMacro', 'callConditionMacro']) X[name] = async args => { blfxCalls.push({ name, args }); };
const { default: AAHandler } = await import(pathToFileURL(path.join(AA_DIR, 'src/system-handlers/workflow-data.js')).href);
await import('../scripts/main.js');
Hooks.callAll('init');
// Only run this module's ready hook (BLFX's needs a real Foundry)
for (const fn of hooks.ready ?? []) if (fn.toString().includes('loadBlfx')) await fn();

/* ---------------- fixtures ---------------- */

const actor = new Actor({ id: 'a1', name: 'Hero', items: { getName: () => null } });
const activity = (type, extra = {}) => ({ id: `act-${type}`, name: type, type, ...extra });
const item = (d, owned = true) => new Item({ ...d, system: { source: {}, identifier: '', ...d.system }, parent: owned ? actor : null });

const longsword = item({ name: 'Longsword +1', type: 'weapon', system: { type: { baseItem: 'longsword' } } });
const rifle = item({ name: 'Antimatter Rifle', type: 'weapon', system: { type: { baseItem: '' } } });
const fireball = item({ name: 'Fireball', type: 'spell', system: { identifier: 'fireball' } });
const meteor = item({ name: 'Meteor Swarm', type: 'spell', system: { identifier: 'meteor-swarm' } });
const bless = item({ name: 'Bless', type: 'spell', system: { identifier: 'bless', activities: { contents: [activity('utility', { effects: [{ effect: { name: 'Bless' } }] })] } } });
// PHB Armor of Agathys: 'Cast' is a heal activity (temp HP); the effect stands for one added by the GM or another module.
const agathysCast = activity('heal', { name: 'Cast', effects: [{ effect: { name: 'Armor of Agathys' } }] });
const agathys = item({ name: 'Armor of Agathys', type: 'spell', system: { identifier: 'armor-of-agathys', activities: { contents: [agathysCast] } } });
// PHB Witch Bolt: attack activity applying "Sustained Lightning", plus a "Bonus Action Damage" activity of type damage.
const wbAttack = activity('attack', { id: 'wb-attack', name: '', damage: { parts: [{}] }, effects: [{ effect: { name: 'Sustained Lightning' } }] });
const wbDamage = activity('damage', { id: 'wb-damage', name: 'Bonus Action Damage', damage: { parts: [{}] } });
const witchBolt = item({ name: 'Witch Bolt', type: 'spell', system: { identifier: 'witch-bolt', activities: { contents: [wbAttack, wbDamage] } } });
const tornado = item({ name: 'Fire Tornado', type: 'feat', system: { identifier: 'blfx-fire-tornado' } });
const unowned = item({ name: 'Longsword', type: 'weapon', system: { type: { baseItem: 'longsword' } } }, false);
const arOff = item({
  name: 'Quiet Longsword', type: 'weapon', system: { type: { baseItem: 'longsword' } },
  flags: { 'boss-loot-assets-premium': { 'act-attack': { autoRec: { enabled: false } } } },
});
const customDamageOnly = item({
  name: 'Homebrew Blade', type: 'weapon', system: { type: { baseItem: 'longsword' } },
  flags: { 'boss-loot-assets-premium': { 'act-attack': { command: 'console.log(1)', eventType: 'After Damage Roll' } } },
});
uuids.set('Item.bless', bless).set('Item.agathys', agathys).set('Item.witchBolt', witchBolt);
const effect = d => new ActiveEffect({ ...d, statuses: Object.assign(new Set(d.statuses ?? []), { first() { return [...this][0]; } }) });

/* ---------------- run through the real A-A workflow ---------------- */

const AA_HAS_ANIMATION = { menu: 'melee', primary: { video: {}, options: {} } };
async function aaPlays(data, animationData = AA_HAS_ANIMATION) {
  globalThis.__aaAnimationData = animationData;
  let stopped = false;
  const probe = d => { probe.data = d; };
  Hooks.on('AutomatedAnimations-WorkflowStart', probe);
  try {
    const result = await AAHandler.make({ token: {}, targets: [], ...data });
    stopped = result === undefined && probe.data?.stopWorkflow === true;
  } catch {
    stopped = probe.data?.stopWorkflow === true; // constructor needs a real token; we only care that it got past the veto
  } finally {
    hooks['AutomatedAnimations-WorkflowStart'].splice(hooks['AutomatedAnimations-WorkflowStart'].indexOf(probe), 1);
  }
  return !stopped;
}

const attack = (it, act = activity('attack')) => ({ item: it, activity: act, rollAttackHook: { item: it, roll: { options: {} } } });
const damage = (it, act = activity('attack')) => ({ item: it, activity: act, rollDamageHook: { item: it } });
const template = (it, act = activity('save')) => ({ item: it, activity: act, isTemplate: true, templateData: {} });
const use = (it, act = activity('utility')) => ({ item: it, activity: act, useItemHook: { item: it } });
const ae = eff => ({ item: eff, activeEffect: true });

const cases = [
  ['Longsword +1 attack (BLFX: weapon longsword)', attack(longsword), false],
  ['Homebrew rifle, no base item', attack(rifle), true],
  ['Fireball template (BLFX: spell fireball)', template(fireball), false],
  ['Meteor Swarm (not in BLFX)', template(meteor), true],
  ['Fireball cast (BLFX: afterItemUse)', use(fireball, activity('save')), false],
  ['BLFX custom item blfx-fire-tornado', template(tornado, activity('utility')), false],
  ['Unowned item (BLFX ignores)', attack(unowned), true],
  ['BLFX auto-rec turned off on the activity', attack(arOff), true],
  ['Custom BLFX animation on damage, A-A attack, mode=activity', attack(customDamageOnly), false],
  ['Bless effect from Bless spell', ae(effect({ name: 'Bless', origin: 'Item.bless', _source: { origin: 'Item.bless' } })), false],
  ['Armor of Agathys effect, mode=activity (BLFX animates the cast)', ae(effect({ name: 'Armor of Agathys', _source: { origin: 'Item.agathys' } })), false],
  ['Witch Bolt attack (BLFX animates it through its effect)', attack(witchBolt, wbAttack), false],
  ['Witch Bolt damage roll of the attack', damage(witchBolt, wbAttack), false],
  ['Witch Bolt Bonus Action Damage', damage(witchBolt, wbDamage), false],
  ['Poisoned condition', ae(effect({ name: 'Poisoned', statuses: ['poisoned'], parent: actor })), false],
  ['Prone condition (no BLFX condition animation)', ae(effect({ name: 'Prone', statuses: ['prone'], parent: actor })), true],
  ['A-A has no animation for it', attack(longsword), true, null],
];

const settingCases = [
  ['mode=trigger: custom BLFX animation on damage, A-A attack', () => settings.set('niks-animation-dedupe.matchMode', 'trigger'), attack(customDamageOnly), true],
  ['mode=trigger: same item, A-A damage', null, damage(customDamageOnly), false],
  ['mode=trigger: Longsword +1 damage (BLFX animates attack only)', null, damage(longsword), true],
  ['mode=trigger: Witch Bolt attack (effect is another moment)', null, attack(witchBolt, wbAttack), true],
  ['mode=trigger: Armor of Agathys effect (BLFX animates cast only)', null, ae(effect({ name: 'Armor of Agathys', _source: { origin: 'Item.agathys' } })), true],
  ['BLFX auto-recognition setting off: Longsword', () => { settings.set('niks-animation-dedupe.matchMode', 'activity'); settings.set('boss-loot-assets-premium.blfxAutoRecognition', false); }, attack(longsword), true],
  ['BLFX auto-recognition setting off: blfx- custom item still plays', null, template(tornado, activity('utility')), false],
  ['BLFX condition animations off: Poisoned', () => settings.set('boss-loot-assets-premium.blfxConditionAnimation', false), ae(effect({ name: 'Poisoned', statuses: ['poisoned'] })), true],
  ['Dedupe module disabled', () => { settings.set('boss-loot-assets-premium.blfxAutoRecognition', true); settings.set('niks-animation-dedupe.enabled', false); }, attack(longsword), true],
];

let fail = 0;
const report = (name, got, want) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: A-A ${got ? 'plays' : 'skipped'}${ok ? '' : ` (expected ${want ? 'plays' : 'skipped'})`}`);
};

console.log(`BLFX loaded ${blfxInitCount}x (must be 1), module api: ${!!game.modules.get('niks-animation-dedupe').api}\n`);
if (blfxInitCount !== 1 || !game.modules.get('niks-animation-dedupe').api) fail++;

for (const [name, data, want, anim] of cases) report(name, await aaPlays(data, anim === null ? null : AA_HAS_ANIMATION), want);
for (const [name, setup, data, want] of settingCases) { setup?.(); report(name, await aaPlays(data), want); }

/* ---------------- Automated Animations first ---------------- */

async function blfxPlays(name, args) {
  blfxCalls.length = 0;
  await X[name](args);
  return blfxCalls.length === 1;
}
const atk = (extra = {}) => activity('attack', { name: 'Attack', damage: { parts: [{}] }, ...extra });
const qwxyz = item({ name: 'Qwxyz', type: 'weapon', system: { type: { baseItem: 'longsword' } } });
const aaOffItem = item({ name: 'Longsword +1', type: 'weapon', system: { type: { baseItem: 'longsword' } }, flags: { autoanimations: { version: 5, isEnabled: false } } });
const fireballSave = activity('save', { name: 'Cast', target: { template: { type: 'sphere' } }, damage: { parts: [{}] } });

const aaFirstCases = [
  ['A-A first: Longsword +1 attack (A-A "Sword")', () => { settings.set('niks-animation-dedupe.enabled', true); settings.set('niks-animation-dedupe.priority', 'aa'); }, 'callMacro', { item: longsword, activity: atk(), trigger: 'afterAttack' }, false],
  ['A-A first: Longsword +1 damage, mode=activity', null, 'callMacro', { item: longsword, activity: atk(), trigger: 'afterDamage' }, false],
  ['A-A first: weapon A-A has nothing for', null, 'callMacro', { item: qwxyz, activity: atk(), trigger: 'afterAttack' }, true],
  ['A-A first: A-A turned off on the item', null, 'callMacro', { item: aaOffItem, activity: atk(), trigger: 'afterAttack' }, true],
  ['A-A first: Fireball template (A-A preset "Fireball")', null, 'callAoeMacro', { item: fireball, activity: fireballSave, trigger: 'createTemplate' }, false],
  ['A-A first: Witch Bolt effect beam (A-A animates the attack)', null, 'callMacro', { item: witchBolt, activity: wbAttack, effect: effect({ name: 'Sustained Lightning' }), trigger: 'afterActiveEffects' }, false],
  ['A-A first: Bless effect (A-A effect "Bless")', null, 'callMacro', { item: bless, effect: effect({ name: 'Bless' }), trigger: 'afterActiveEffects' }, false],
  ['A-A first: Poisoned condition (A-A effect "Poisoned")', null, 'callConditionMacro', { effect: effect({ name: 'Poisoned', statuses: ['poisoned'] }) }, false],
  ['A-A first: Deafened condition (not in A-A effects)', null, 'callConditionMacro', { effect: effect({ name: 'Deafened', statuses: ['deafened'] }) }, true],
  ['A-A first: saving throw (A-A never animates)', null, 'callMacro', { item: longsword, activity: atk(), trigger: 'afterRollSavingThrow' }, true],
  ['A-A first, mode=trigger: Longsword +1 damage (A-A plays on attack)', () => settings.set('niks-animation-dedupe.matchMode', 'trigger'), 'callMacro', { item: longsword, activity: atk(), trigger: 'afterDamage' }, true],
  ['A-A first, mode=trigger: Witch Bolt effect beam (effect not in A-A effects)', null, 'callMacro', { item: witchBolt, activity: wbAttack, effect: effect({ name: 'Sustained Lightning' }), trigger: 'afterActiveEffects' }, true],
  ['A-A first, mode=trigger: Longsword +1 attack', null, 'callMacro', { item: longsword, activity: atk(), trigger: 'afterAttack' }, false],
  ['A-A first, mode=trigger, A-A plays on damage: Longsword +1 damage', () => settings.set('autoanimations.playonDamageCore', true), 'callMacro', { item: longsword, activity: atk(), trigger: 'afterDamage' }, false],
  ['A-A first: all A-A animations off', () => { settings.set('autoanimations.playonDamageCore', false); settings.set('niks-animation-dedupe.matchMode', 'activity'); settings.set('autoanimations.killAllAnim', 'off'); }, 'callMacro', { item: longsword, activity: atk(), trigger: 'afterAttack' }, true],
  ['BLFX first: wrapper lets BLFX through', () => { settings.set('autoanimations.killAllAnim', 'on'); settings.set('niks-animation-dedupe.priority', 'blfx'); }, 'callMacro', { item: longsword, activity: atk(), trigger: 'afterAttack' }, true],
];

for (const [name, setup, entry, args, want] of aaFirstCases) {
  setup?.();
  const got = await blfxPlays(entry, args);
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: BLFX ${got ? 'plays' : 'skipped'}${ok ? '' : ` (expected ${want ? 'plays' : 'skipped'})`}`);
}

settings.set('niks-animation-dedupe.priority', 'aa');
report('A-A first: A-A is not skipped for Longsword +1', await aaPlays(attack(longsword)), true);

/* ---------------- priority by name ---------------- */

const setOverrides = list => settings.set('niks-animation-dedupe.overrides', list);
settings.set('boss-loot-assets-premium.blfxConditionAnimation', true);
settings.set('boss-loot-assets-premium.blfxAutoRecognition', true);
// Global A-A first, BLFX picked for some names.
setOverrides([{ match: 'witch bolt', priority: 'blfx' }, { match: 'Bless', priority: 'blfx' }, { match: 'poisoned', priority: 'blfx' }]);
report('By name, global A-A: "witch bolt" matches identifier witch-bolt, A-A skipped', await aaPlays(attack(witchBolt, wbAttack)), false);
report('By name, global A-A: Bless effect matched by name, A-A skipped', await aaPlays(ae(effect({ name: 'Bless', origin: 'Item.bless', _source: { origin: 'Item.bless' } }))), false);
report('By name, global A-A: Poisoned matched by status, A-A skipped', await aaPlays(ae(effect({ name: 'Vergiftet', statuses: ['poisoned'], parent: actor }))), false);
report('By name, global A-A: Longsword +1 not listed, A-A plays', await aaPlays(attack(longsword)), true);
for (const [name, entry, args, want] of [
  ['By name, global A-A: BLFX plays its Witch Bolt beam', 'callMacro', { item: witchBolt, activity: wbAttack, effect: effect({ name: 'Sustained Lightning' }), trigger: 'afterActiveEffects' }, true],
  ['By name, global A-A: BLFX skipped for unlisted Longsword +1', 'callMacro', { item: longsword, activity: atk(), trigger: 'afterAttack' }, false],
]) {
  const got = await blfxPlays(entry, args);
  if (got !== want) fail++;
  console.log(`${got === want ? 'PASS' : 'FAIL'}  ${name}: BLFX ${got ? 'plays' : 'skipped'}`);
}
// Global BLFX first, A-A picked for some names.
settings.set('niks-animation-dedupe.priority', 'blfx');
setOverrides([{ match: 'Longsword +1', priority: 'aa' }, { match: 'witch-bolt', priority: 'aa' }]);
report('By name, global BLFX: Longsword +1 listed for A-A, A-A plays', await aaPlays(attack(longsword)), true);
report('By name, global BLFX: Fireball not listed, A-A skipped', await aaPlays(template(fireball)), false);
report('By name, global BLFX: Witch Bolt effect matched via its item, A-A plays', await aaPlays(ae(effect({ name: 'Sustained Lightning', _source: { origin: 'Item.witchBolt' } }))), true);
{
  const got = await blfxPlays('callMacro', { item: longsword, activity: atk(), trigger: 'afterAttack' });
  if (got) fail++;
  console.log(`${got ? 'FAIL' : 'PASS'}  By name, global BLFX: BLFX skipped for Longsword +1 (A-A animates it): BLFX ${got ? 'plays' : 'skipped'}`);
}
// Duplicate list rows are saved with BLFX's key: base item for weapons.
setOverrides([{ match: 'longsword', priority: 'aa' }]);
report('By name, global BLFX: weapon matched by base item "longsword", A-A plays', await aaPlays(attack(longsword)), true);
// None: neither module plays, whichever is first and whether or not the other would animate.
for (const global of ['blfx', 'aa']) {
  settings.set('niks-animation-dedupe.priority', global);
  setOverrides([{ match: 'longsword', priority: 'none' }, { match: 'Antimatter Rifle', priority: 'none' }, { match: 'poisoned', priority: 'none' }]);
  report(`By name None, global ${global}: A-A skipped for Longsword +1`, await aaPlays(attack(longsword)), false);
  report(`By name None, global ${global}: A-A skipped for Antimatter Rifle (BLFX has nothing)`, await aaPlays(attack(rifle)), false);
  report(`By name None, global ${global}: A-A skipped for Poisoned`, await aaPlays(ae(effect({ name: 'Vergiftet', statuses: ['poisoned'], parent: actor }))), false);
  report(`By name None, global ${global}: Bless not listed, unaffected`, await aaPlays(use(bless)), global === 'aa' || !(await game.modules.get('niks-animation-dedupe').api.blfxWillAnimate(bless, bless.system.activities.contents[0], ['afterItemUse', 'postUseActivity'])));
  for (const [name, entry, args] of [
    ['Longsword +1 attack', 'callMacro', { item: longsword, activity: atk(), trigger: 'afterAttack' }],
    ['Poisoned', 'callConditionMacro', { effect: effect({ name: 'Vergiftet', statuses: ['poisoned'], parent: actor }) }],
  ]) {
    const got = await blfxPlays(entry, args);
    if (got) fail++;
    console.log(`${got ? 'FAIL' : 'PASS'}  By name None, global ${global}: BLFX ${got ? 'plays' : 'skipped'} for ${name}`);
  }
}
settings.set('niks-animation-dedupe.enabled', false);
report('By name None, Prevent double animations off: A-A plays', await aaPlays(attack(longsword)), true);
settings.set('niks-animation-dedupe.enabled', true);
settings.set('niks-animation-dedupe.priority', 'blfx');
setOverrides([]);

/* ---------------- duplicate list ---------------- */

{
  const list = game.modules.get('niks-animation-dedupe').api.listDuplicates();
  const has = (category, key) => list.some(r => r.category === category && r.key === key);
  for (const [category, key, want] of [
    ['spell', 'witch-bolt', true], ['spell', 'fireball', true], ['weapon', 'longsword', true], ['condition', 'poisoned', true],
    ['condition', 'deafened', false], // A-A Global Menu has no Deafened effect
  ]) {
    const got = has(category, key);
    if (got !== want) fail++;
    console.log(`${got === want ? 'PASS' : 'FAIL'}  Duplicate list: ${category} ${key} ${got ? 'listed' : 'not listed'}`);
  }
  const keysUnique = new Set(list.map(r => r.key)).size === list.length;
  const web = list.find(r => r.key === 'web');
  const merged = keysUnique && web?.categories?.includes('spell') && web.categories.includes('feat');
  if (!merged) fail++;
  console.log(`${merged ? 'PASS' : 'FAIL'}  Duplicate list: one row per key, "web" has both its types (${web?.categories})`);
  const tagged = list.find(r => r.key === 'fireball')?.tags?.includes('template') && list.find(r => r.key === 'poisoned')?.tags?.includes('effect');
  if (!tagged) fail++;
  console.log(`${tagged ? 'PASS' : 'FAIL'}  Duplicate list: tags (Fireball template, Poisoned effect)`);
  const spelled = list.find(r => r.key === 'arms-of-hadar')?.name;
  if (spelled && spelled !== 'Arms of Hadar') fail++;
  console.log(`${!spelled || spelled === 'Arms of Hadar' ? 'PASS' : 'FAIL'}  Duplicate list: A-A spelling used for the name (${spelled})`);
  const ok = list.length > 100 && list.every(r => r.key && r.name && r.aa && r.category && r.source === 'both');
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  Duplicate list: ${list.length} rows, all with key, name, A-A entry and type`);

  // With single-module rows.
  const all = game.modules.get('niks-animation-dedupe').api.listDuplicates({ single: true });
  const bySource = s => all.filter(r => r.source === s);
  const both = bySource('both'), blfxOnly = bySource('blfx'), aaOnly = bySource('aa');
  const same = both.length === list.length;
  const shapes = blfxOnly.every(r => !r.aa && r.blfxTags && r.category !== 'aa') && aaOnly.every(r => r.key.startsWith('aa:') && r.category === 'aa' && r.aa && !r.blfxTags.length);
  const keys = new Set(all.map(r => r.key)).size === all.length;
  const deafened = blfxOnly.some(r => r.category === 'condition' && r.key === 'deafened');
  const noOverlap = !aaOnly.some(r => both.some(b => b.aa.replace(/\s+/g, '').toLowerCase() === r.aa.replace(/\s+/g, '').toLowerCase()));
  for (const [name, cond] of [
    [`single: same ${both.length} rows for both, plus ${blfxOnly.length} BLFX only and ${aaOnly.length} A-A only`, same && blfxOnly.length > 0 && aaOnly.length > 0],
    ['single: row shapes (BLFX only without A-A entry, A-A only keyed "aa:<label>")', shapes],
    ['single: keys unique', keys],
    ['single: Deafened listed as BLFX only', deafened],
    ['single: A-A only rows are entries no BLFX row uses', noOverlap],
  ]) {
    if (!cond) fail++;
    console.log(`${cond ? 'PASS' : 'FAIL'}  Duplicate list: ${name}`);
  }
  globalThis.__aaOnlyRow = aaOnly.find(r => ['melee', 'range', 'ontoken'].includes(r.aaMenu));
}

/* ---------------- A-A entry keys ("aa:<label>") ---------------- */

{
  const row = globalThis.__aaOnlyRow;
  const api = game.modules.get('niks-animation-dedupe').api;
  const names = await import('../scripts/names.js');
  const norm = names.normalizeName('AA: Magic  Missile') === 'aa:magic-missile' && names.normalizeName('aa:magic-missile') === 'aa:magic-missile' && names.normalizeName('Witch Bolt') === 'witch-bolt';
  if (!norm) fail++;
  console.log(`${norm ? 'PASS' : 'FAIL'}  A-A entry key: "AA: Magic  Missile" and "aa:magic-missile" compare equal`);
  if (row) {
    const thing = item({ name: row.aa, type: 'feat', system: { identifier: 'something-else' } });
    settings.set('niks-animation-dedupe.overrides', [{ match: row.key, priority: 'none' }]);
    const p = api.priorityFor(thing);
    report(`A-A entry key: "${row.key}" set to None, A-A skipped for an item it animates`, await aaPlays(use(thing)), false);
    const other = api.priorityFor(longsword);
    const ok = p === 'none' && other === settings.get('niks-animation-dedupe.priority');
    if (!ok) fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  A-A entry key: matches that item only (${p}, Longsword +1: ${other})`);
    settings.set('niks-animation-dedupe.overrides', []);
  } else {
    fail++;
    console.log('FAIL  A-A entry key: no A-A only melee / ranged / on-token entry to test with');
  }
}

/* ---------------- A-A's real lookup (findAnimation.js handleItem) ---------------- */

// The loader stubs findAnimation.js for the workflow tests, so load the real file here with its own search module.
const { AAAutorecFunctions } = await import(pathToFileURL(path.join(AA_DIR, 'src/autorec/search.js')).href);
// A-A sorts its whole Global Menu again for every lookup, which takes minutes for this many. Sorting depends only on
// the entries, so each distinct set of menus is sorted once, by A-A's own code.
const sortedMenus = new Map();
class CachedAutorec extends AAAutorecFunctions {
  static sortAndFilterMenus(menus) {
    const entries = Object.values(menus).flat();
    const key = `${entries.length}/${entries[0]?.id}/${entries.at(-1)?.id}`;
    if (!sortedMenus.has(key)) sortedMenus.set(key, super.sortAndFilterMenus(menus));
    return sortedMenus.get(key);
  }
}
globalThis.__aaReal = {
  AAAutorecFunctions: CachedAutorec,
  AAAutorecManager: { getAutorecEntries: () => ({ ...aaMenus }) }, // handleItem only changes the outer object
  getFlags: doc => (Number(doc?.flags?.autoanimations?.version) >= 5 ? doc.flags.autoanimations : undefined),
  debug() {},
};
const findAnimationFile = path.join(DATA, 'findAnimation.real.mjs');
fs.writeFileSync(findAnimationFile, 'const { AAAutorecFunctions, AAAutorecManager, getFlags, debug } = globalThis.__aaReal;\n'
  + fs.readFileSync(path.join(AA_DIR, 'src/system-handlers/findAnimation.js'), 'utf8').replace(/^import .*$/gm, ''));
const { handleItem } = await import(pathToFileURL(findAnimationFile).href);
const { aaLookup, aaAnimation } = await import('../scripts/aa.js');
const { ANIMATION_MAP } = await import(new URL('./animationMap.js', BLFX_ENTRY).href);
const checkThat = (name, cond, info = '') => { if (!cond) fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? ` (${info})` : ''}`); };
const title = key => key.split('-').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
const aaFlagged = (name, flags) => item({ name, type: 'consumable', flags: { autoanimations: { version: 5, ...flags } } });

{
  const id = e => (e ? `${e.menu}/${e.id}/${e.label}` : 'none');
  const ammos = [null, item({ name: 'Needle', type: 'consumable' }), item({ name: 'Zzz', type: 'consumable' }),
    aaFlagged('Needle', { isEnabled: false }), aaFlagged('Zzz', { isEnabled: true, isCustomized: true, menu: 'range', label: 'own' })];
  const wrong = [];
  let count = 0;
  for (const type of ['spell', 'weapon', 'feat', 'consumable', 'equipment']) {
    for (const key of Object.keys(ANIMATION_MAP.dnd5e[type] ?? {})) {
      const it = item({ name: title(key), type });
      for (const act of [activity('attack', { name: '' }), activity('attack', { name: 'Fire Bolt' })]) {
        for (const [options, data] of [[{}, {}], [{ isTemplate: true }, { isTemplate: true }], ...ammos.slice(1).map(ammo => [{ ammo }, { ammoItem: ammo }])]) {
          const real = await handleItem({ item: it, activity: act, overrideNames: act.name ? [act.name] : [], ...data });
          count++;
          if (id(aaLookup(it, act, options)) !== id(real)) wrong.push(`${key}: ${id(aaLookup(it, act, options))} / ${id(real)}`);
        }
      }
    }
  }
  checkThat(`A-A lookup: same result as A-A's handleItem for ${count} lookups, with activity names, templates and ammunition`, count > 1000 && !wrong.length, wrong.slice(0, 3).join(', '));
}

/* ---------------- one module only steps aside for an animation that plays ---------------- */

{
  const N = 'niks-animation-dedupe.', B = 'boss-loot-assets-premium.';
  const api = game.modules.get('niks-animation-dedupe').api;
  const reset = priority => { settings.set(`${N}priority`, priority).set(`${N}matchMode`, 'activity').set(`${N}enabled`, true); setOverrides([]); };
  const blfxReport = async (name, entry, args, want) => { const got = await blfxPlays(entry, args); checkThat(`${name}: BLFX ${got ? 'plays' : 'skipped'}`, got === want); };

  // BLFX's Animation Editor world setting off: BLFX registers no hooks
  reset('blfx');
  settings.set(`${B}blfxMacroEditor`, false);
  report('BLFX Animation Editor setting off: Longsword +1', await aaPlays(attack(longsword)), true);
  report('BLFX Animation Editor setting off: Poisoned', await aaPlays(ae(effect({ name: 'Poisoned', statuses: ['poisoned'], parent: actor }))), true);
  settings.set(`${B}blfxMacroEditor`, true);

  // Template scripts BLFX refuses on V14
  const templateScript = command => item({ name: 'Zzq', type: 'spell', flags: { 'boss-loot-assets-premium': { tpl: { command, eventType: 'After Template Create' } } } });
  const tpl = activity('save', { id: 'tpl' });
  report('Outdated BLFX template script', await aaPlays(template(templateScript('const elevation = templateDocument.elevation ?? 0;'), tpl)), true);
  report('Current BLFX template script', await aaPlays(template(templateScript('console.log(1)'), tpl)), false);

  // Excluded type: A-A finds melee "Shield" for the spell, but that entry excludes spells
  reset('aa');
  const shield = item({ name: 'Shield', type: 'spell', system: { identifier: 'shield' } });
  const cast = activity('utility', { name: '' });
  checkThat('Excluded type: A-A finds an entry for the Shield spell but doesn\'t play it', aaLookup(shield, cast) && !aaAnimation(shield, cast));
  await blfxReport('A-A first: Shield spell (A-A entry excludes spells)', 'callMacro', { item: shield, activity: cast, trigger: 'afterItemUse' }, true);

  // Ammunition
  const needle = item({ id: 'needle', name: 'Needle', type: 'consumable' });
  const shooter = new Actor({ id: 'a2', items: { getName: () => null, get: id => (id === 'needle' ? needle : null) } });
  const gun = new Item({ name: 'Qwxyz', type: 'weapon', system: { source: {}, type: { baseItem: 'longbow' } }, parent: shooter });
  const shot = options => ({ item: gun, activity: atk(), roll: { options }, trigger: 'afterAttack' });
  await blfxReport('A-A first: weapon A-A has nothing for, ammunition it animates', 'callMacro', shot({ ammunition: 'needle' }), false);
  await blfxReport('A-A first: same weapon without ammunition', 'callMacro', shot({}), true);
  needle.system.properties = new Set(['ret']);
  await blfxReport('A-A first: returning ammunition (A-A isn\'t told about it)', 'callMacro', shot({ ammunition: 'needle' }), true);

  // An effect with another priority than its item: exactly one of attack and beam is left, never neither
  const beam = effect({ name: 'Sustained Lightning', uuid: 'ae.beam', _source: { origin: 'Item.witchBolt' } });
  const beamArgs = { item: witchBolt, activity: wbAttack, effect: beam, trigger: 'afterActiveEffects' };
  for (const choice of ['aa', 'none']) {
    reset('blfx');
    setOverrides([{ match: 'Sustained Lightning', priority: choice }]);
    report(`Effect set to ${choice}, BLFX first: Witch Bolt attack`, await aaPlays(attack(witchBolt, wbAttack)), true);
    await blfxReport(`Effect set to ${choice}, BLFX first: Witch Bolt beam`, 'callMacro', beamArgs, false);
  }
  reset('blfx');
  report('Effect on Default, BLFX first: Witch Bolt attack', await aaPlays(attack(witchBolt, wbAttack)), false);
  await blfxReport('Effect on Default, BLFX first: Witch Bolt beam', 'callMacro', beamArgs, true);

  // Conditions caused by an item are compared with conditions only
  const rosAct = activity('attack', { id: 'ros', name: '', damage: { parts: [{}] }, effects: [{ effect: { name: 'Poisoned', statuses: ['poisoned'] } }] });
  uuids.set('Item.ros', item({ name: 'Ray of Sickness', type: 'spell', system: { identifier: 'ray-of-sickness', activities: { contents: [rosAct] } } }));
  report('Poisoned caused by Ray of Sickness', await aaPlays(ae(effect({ name: 'Poisoned', statuses: ['poisoned'], parent: actor, _source: { origin: 'Item.ros' } }))), true);
  report('Ray of Sickness attack', await aaPlays(attack(uuids.get('Item.ros'), rosAct)), false);
  const holdAct = activity('save', { id: 'hold', name: '', effects: [{ effect: { name: 'Hold Person', statuses: ['paralyzed'] } }] });
  uuids.set('Item.hold', item({ name: 'Hold Person', type: 'spell', system: { identifier: 'hold-person', activities: { contents: [holdAct] } } }));
  const holdPlays = await api.blfxWillAnimate(uuids.get('Item.hold'), holdAct, ['afterItemUse', 'postUseActivity', 'afterActiveEffects', 'afterDamage']);
  report('Hold Person effect (named like its spell, with a condition status) belongs to the spell', await aaPlays(ae(effect({ name: 'Hold Person', statuses: ['paralyzed'], parent: actor, _source: { origin: 'Item.hold' } }))), !holdPlays);

  // Names with apostrophes and slashes, and items whose identifier BLFX doesn't know
  setOverrides([{ match: 'melfs-acid-arrow', priority: 'none' }, { match: 'Enlarge/Reduce', priority: 'none' }]);
  checkThat('Names: list row melfs-acid-arrow matches Melf\'s Acid Arrow', api.priorityFor(item({ name: 'Melf\'s Acid Arrow', type: 'spell', system: { identifier: 'my-own' } })) === 'none');
  checkThat('Names: Enlarge/Reduce matches the identifier enlarge-reduce', api.priorityFor(item({ name: 'Vergrößern', type: 'spell', system: { identifier: 'enlarge-reduce' } })) === 'none');
  setOverrides([{ match: 'fireball', priority: 'none' }]);
  checkThat('Names: BLFX\'s own key is matched ("Fireball!" is fireball for BLFX)', api.priorityFor(item({ name: 'Fireball!', type: 'spell', system: { identifier: 'my-own' } })) === 'none');
  const rows = new Map(api.listDuplicates().map(r => [r.key, r]));
  const wanted = { 'hunters-mark': 'Hunter\'s Mark', 'dragons-breath': 'Dragon\'s Breath', 'bigbys-hand': 'Bigby\'s Hand', 'blindness-deafness': 'Blindness/Deafness', 'enlarge-reduce': 'Enlarge/Reduce', barkskin: 'Barkskin', stoneskin: 'Stoneskin' };
  const missing = Object.entries(wanted).filter(([key, name]) => rows.get(key)?.name !== name).map(([key]) => key);
  checkThat('Duplicate list: names with apostrophes or slashes and effect-only entries are listed for both modules', !missing.length, missing.join(', '));

  // "aa:" entry A-A finds by the activity's name
  const staff = item({ name: 'Qwxyz Staff', type: 'equipment' });
  const bolt = activity('attack', { name: 'Fire Bolt', damage: { parts: [{}] } });
  setOverrides([{ match: `aa:${aaLookup(staff, bolt).label}`, priority: 'none' }]);
  report('A-A entry set to None, found by the activity\'s name', await aaPlays(attack(staff, bolt)), false);
  report('A-A entry set to None, another activity of the item', await aaPlays(attack(staff, activity('attack', { name: 'Qwxyz' }))), true);

  // The end of an effect follows its start
  reset('blfx');
  const grow = effect({ name: 'Qwxyz Growth', uuid: 'ae.grow' });
  const growArgs = trigger => ({ item: longsword, activity: atk(), effect: grow, trigger });
  await blfxReport('Effect start, BLFX first', 'callMacro', growArgs('afterActiveEffects'), true);
  settings.set(`${N}priority`, 'aa');
  await blfxReport('Effect end after switching to A-A first', 'callMacro', growArgs('deleteActiveEffects'), true);
  await blfxReport('Effect start, A-A first', 'callMacro', growArgs('afterActiveEffects'), false);
  settings.set(`${N}priority`, 'blfx');
  await blfxReport('Effect end after switching to BLFX first', 'callMacro', growArgs('deleteActiveEffects'), false);
  settings.set(`${N}priority`, 'aa');
  grow.flags = { 'boss-loot-assets-premium': { blfxCustom: { scale: 1 } } };
  await blfxReport('Effect end after a reload, BLFX had changed the token', 'callMacro', growArgs('deleteActiveEffects'), true);
  const poisoned = effect({ name: 'Poisoned', uuid: 'ae.poisoned', statuses: ['poisoned'], parent: actor });
  report('A-A effect start, A-A first', await aaPlays({ ...ae(poisoned), tieToDocuments: true }), true);
  settings.set(`${N}priority`, 'blfx');
  report('A-A effect end after switching to BLFX first', await aaPlays(ae(poisoned)), true);
  report('A-A effect start, BLFX first', await aaPlays({ ...ae(poisoned), tieToDocuments: true }), false);
  reset('blfx');
}

/* ---------------- looping animations for Nik's Sequencer ---------------- */

{
  const paths = game.modules.get('niks-animation-dedupe').api.persistentAnimationPaths;
  const saved = ['priority', 'enabled', 'overrides'].map(k => [k, settings.get(`niks-animation-dedupe.${k}`)]);
  settings.set('niks-animation-dedupe.priority', 'blfx').set('niks-animation-dedupe.enabled', true).set('niks-animation-dedupe.overrides', []);
  settings.set('boss-loot-assets-premium.blfxAutoRecognition', true);
  const radius = (type = 'utility') => activity(type, { target: { template: { type: 'radius' } } });
  const spell = (name, identifier, act, extra = {}) => item({ name, type: 'spell', system: { identifier, activities: { contents: [act] } }, ...extra });
  const check = async (name, it, want, unwanted = []) => {
    const got = await paths(it);
    const ok = want.every(p => got.has(p)) && !unwanted.some(p => got.has(p));
    if (!ok) fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  Looping animations: ${name}${ok ? '' : ` (got ${JSON.stringify([...got])})`}`);
  };

  // BLFX macro that sets its looping animation in code (good / evil variant)
  await check('Spirit Guardians, BLFX macro code', spell('Spirit Guardians', 'spirit-guardians', radius()), [
    'blfx.spell.template.circle.spirit_guardians.1.loop.color1', 'blfx.spell.template.circle.spirit_guardians.1.loop.color2',
  ]);
  // BLFX auto-rec parameters: ANIMATION3 with PERSIST3, not the one-shot ANIMATION1
  await check('Aura of Vitality, BLFX PERSIST parameter', spell('Aura of Vitality', 'aura-of-vitality', radius('heal')),
    ['blfx.spell.template.circle.emanating.aura10.loop.vitality1.color1'], ['blfx.spell.cast.light_flare.2.center.color1']);
  {
    const got = await paths(spell('Fireball', 'fireball', radius('save')));
    if (got.size) fail++;
    console.log(`${got.size ? 'FAIL' : 'PASS'}  Looping animations: Fireball has none${got.size ? ` (got ${JSON.stringify([...got])})` : ''}`);
  }
  // Unowned items: BLFX ignores them
  const unownedSg = item({ name: 'Spirit Guardians', type: 'spell', system: { identifier: 'spirit-guardians', activities: { contents: [radius()] } } }, false);
  await check('Unowned Spirit Guardians: nothing from BLFX', unownedSg, [], ['blfx.spell.template.circle.spirit_guardians.1.loop.color1']);

  // A-A first: templatefx entry attached to the template (Global Menu "Inner Radiance")
  settings.set('niks-animation-dedupe.priority', 'aa');
  await check('A-A first: Inner Radiance template, attached to the template', spell('Inner Radiance', 'inner-radiance', radius()),
    ['autoanimations.templatefx.circle.detectmagic.01.yellow']);
  // A-A effect menu on an effect of the item (Global Menu "Abjuration Ward", persistent on the token)
  const ward = item({ name: 'Arcane Ward', type: 'feat', system: { identifier: 'arcane-ward', activities: { contents: [] } }, effects: [effect({ name: 'Abjuration Ward' })] });
  await check('A-A effect animation on an item effect', ward, ['autoanimations.static.shieldfx.energyfield.01.purple']);
  // Duplicates: A-A first and A-A animates Spirit Guardians, so BLFX's loop isn't prepared
  const sg = spell('Spirit Guardians', 'spirit-guardians', radius());
  const aaHasSg = (await paths(sg)).has('blfx.spell.template.circle.spirit_guardians.1.loop.color1') === false;
  console.log(`INFO  Looping animations: A-A first, Spirit Guardians: ${[...(await paths(sg))].join(', ') || 'nothing'}`);
  settings.set('niks-animation-dedupe.enabled', false);
  await check('Prevent double animations off: both modules', sg, ['blfx.spell.template.circle.spirit_guardians.1.loop.color1']);
  if (!aaHasSg) console.log('INFO  (A-A has no Spirit Guardians entry in this Global Menu, so BLFX\'s loop stays)');

  for (const [k, v] of saved) settings.set(`niks-animation-dedupe.${k}`, v);
}

/* ---------------- one-shot animations for Nik's Sequencer ---------------- */

{
  const api = game.modules.get('niks-animation-dedupe').api;
  const saved = ['priority', 'enabled', 'overrides'].map(k => [k, settings.get(`niks-animation-dedupe.${k}`)]);
  settings.set('niks-animation-dedupe.priority', 'blfx').set('niks-animation-dedupe.enabled', true).set('niks-animation-dedupe.overrides', []);
  const radius = (type = 'utility') => activity(type, { target: { template: { type: 'radius' } } });
  const spell = (name, identifier, act) => item({ name, type: 'spell', system: { identifier, activities: { contents: [act] } } });
  const isLoop = p => /\.loop(\.|$)/.test(p);
  const check = (name, cond, got) => {
    if (!cond) fail++;
    console.log(`${cond ? 'PASS' : 'FAIL'}  One-shot animations: ${name}${cond ? '' : ` (got ${JSON.stringify([...got])})`}`);
  };

  const fireball = await api.oneShotAnimationPaths(spell('Fireball', 'fireball', radius('save')));
  console.log(`INFO  One-shot animations: Fireball: ${[...fireball].join(', ') || 'nothing'}`);
  // BLFX plays the cast swirl (".loop.") for a set time, not persistent: a one-shot for Sequencer. No sounds, no impact table.
  check('Fireball: BLFX parameters only, no sounds or impact table', fireball.size > 0 && [...fireball].every(p => p.startsWith('blfx.spell.'))
    && !fireball.has('blfx.spell.impact.damage.acid.1.color1') && fireball.has('blfx.spell.template.circle.explosion1.fireball1.orange'), fireball);
  const vitality = await api.oneShotAnimationPaths(spell('Aura of Vitality', 'aura-of-vitality', radius('heal')));
  check('Aura of Vitality: ANIMATION1 without PERSIST1, not the loop', vitality.has('blfx.spell.cast.light_flare.2.center.color1')
    && !vitality.has('blfx.spell.template.circle.emanating.aura10.loop.vitality1.color1'), vitality);
  const sg = await api.oneShotAnimationPaths(spell('Spirit Guardians', 'spirit-guardians', radius()));
  check('Spirit Guardians: macro loops stay out of one-shots', ![...sg].some(isLoop), sg);
  const loopsStillLoops = await api.persistentAnimationPaths(spell('Spirit Guardians', 'spirit-guardians', radius()));
  check('Spirit Guardians: loops unchanged', loopsStillLoops.has('blfx.spell.template.circle.spirit_guardians.1.loop.color1'), loopsStillLoops);

  settings.set('niks-animation-dedupe.priority', 'aa');
  const radiance = await api.oneShotAnimationPaths(spell('Inner Radiance', 'inner-radiance', radius()));
  check('A-A first: Inner Radiance template loop is not a one-shot', !radiance.has('autoanimations.templatefx.circle.detectmagic.01.yellow'), radiance);
  const fireballAA = await api.oneShotAnimationPaths(spell('Fireball', 'fireball', radius('save')));
  console.log(`INFO  One-shot animations: A-A first, Fireball: ${[...fireballAA].join(', ') || 'nothing'}`);
  check('A-A first: Fireball preset (projectile and explosion)', fireballAA.has('autoanimations.range.spell.fireballbeam.01.orange')
    && fireballAA.has('autoanimations.static.spell.fireball.explode.orange') && [...fireballAA].every(p => p.startsWith('autoanimations.')), fireballAA);

  // Expanding paths to files: a path with many files (all colours, every distance) is skipped.
  const { oneShotFilesOf } = await import('../scripts/background-preparation.js');
  const savedSequencer = globalThis.Sequencer;
  const db = { 'x.few': ['a/1.webm', 'a/2.webm', 'a/2.webm', 'a/x.ogg'], 'x.many': Array.from({ length: 20 }, (_, i) => `b/${i}.webm`) };
  globalThis.Sequencer = { Database: { entryExists: p => p in db, getAllFileEntries: p => db[p] } };
  const few = oneShotFilesOf('x.few');
  check('path with few files: its .webm files, once', JSON.stringify(few) === '["a/1.webm","a/2.webm"]', few);
  check('path with many files is skipped', oneShotFilesOf('x.many').length === 0, oneShotFilesOf('x.many'));
  check('file path and unknown path', JSON.stringify(oneShotFilesOf('c/d.webm')) === '["c/d.webm"]' && oneShotFilesOf('x.none').length === 0, oneShotFilesOf('x.none'));
  globalThis.Sequencer = savedSequencer;

  for (const [k, v] of saved) settings.set(`niks-animation-dedupe.${k}`, v);
}

/* ---------------- A-A lookup and the cost of the background preparation ---------------- */

{
  const check = (name, cond, info = '') => { if (!cond) fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  Background lookup: ${name}${info ? ` (${info})` : ''}`); };
  const { aaLookup } = await import('../scripts/aa.js');
  const { collectSpritesheetFiles } = await import('../scripts/background-preparation.js');
  const { AAAutorecFunctions: F } = await import(pathToFileURL(path.join(AA_DIR, 'src/autorec/search.js')).href);
  const { version, aefx, ...itemMenus } = structuredClone(aaMenus);
  const names = [...new Set(Object.values({ ...itemMenus, aefx }).flat().map(e => e?.label).filter(Boolean))].flatMap(n => [n, `Greater ${n} +1`]);

  // Same result as A-A's own search, for every Global Menu label and a longer name containing it.
  const sorted = F.sortAndFilterMenus(itemMenus);
  const sortedEffects = F.sortAndFilterMenus({ aefx });
  const id = e => (e ? `${e.menu}/${e.id}/${e.label}` : 'none');
  const wrong = names.filter(name => id(aaLookup({ name }, null, { flags: null })) !== id(F.allMenuSearch(sorted, F.rinseName(name), name))
    || id(aaLookup({ name }, null, { flags: null, activeEffect: true })) !== id(F.allMenuSearch(sortedEffects, F.rinseName(name), name)));
  check(`same entries as A-A's own search for ${names.length} names`, names.length > 1000 && !wrong.length, wrong.slice(0, 3).join(', '));

  // The menus are read once, and again after the Global Menu changed.
  const manager = globalThis.AutomatedAnimations.AutorecManager;
  const original = manager.getAutorecEntries;
  let reads = 0;
  const extra = { id: 'new', menu: 'melee', label: 'Zzyzx Test Blade', primary: {} };
  manager.getAutorecEntries = () => { reads++; const menus = original(); menus.melee = [...menus.melee, extra]; return menus; };
  const find = () => aaLookup({ name: 'Zzyzx Test Blade' }, null, { flags: null });
  const before = find();
  Hooks.callAll('updateSetting', { key: 'core.time' });
  find();
  const unrelated = reads;
  Hooks.callAll('updateSetting', { key: 'autoanimations.aaAutorec-melee' });
  const after = find();
  find();
  check('Global Menu kept between lookups, read again after it changed', before?.id !== 'new' && unrelated === 0 && after?.id === 'new' && reads === 1, `${reads} read`);
  manager.getAutorecEntries = original;
  Hooks.callAll('updateSetting', { key: 'autoanimations.aaAutorec-melee' });

  // A big party: the whole list, in short slices.
  const savedActors = game.actors;
  const party = names.slice(0, 900).map(name => item({ name, type: 'spell', system: { identifier: name.toLowerCase().replace(/\W+/g, '-'), activities: { contents: [activity('attack'), activity('save')] } } }));
  const hero = { hasPlayerOwner: true, items: party };
  game.actors = [hero, { hasPlayerOwner: true, items: party }];
  globalThis.canvas = { tokens: { placeables: [] } };
  const added = [];
  let work = 0, longest = 0, slices = 0, wait;
  // Stands in for the browser: measures each stretch between two idle callbacks.
  let start = 0;
  const stop = () => { if (start) { const ms = performance.now() - start; work += ms; longest = Math.max(longest, ms); slices++; } };
  globalThis.requestIdleCallback = fn => { stop(); start = 0; setTimeout(() => { start = performance.now(); fn(); }, 0); };
  check('switched off: not registered with Sequencer', !hooks['sequencer.collectSpritesheetFiles']?.length);
  collectSpritesheetFiles({ add: (p, priority) => added.push([p, priority]), wait: promise => { wait = promise; } });
  await wait;
  stop();
  delete globalThis.requestIdleCallback;
  game.actors = savedActors;
  console.log(`INFO  Background lookup: 1800 items, ${Math.round(work)} ms in ${slices} slices, longest ${Math.round(longest)} ms, ${added.length} paths`);
  check('works in many short slices', slices > 5 && work / slices < 16, `${(work / slices).toFixed(1)} ms on average`);
  check('each path is added once', added.length > 0 && new Set(added.map(([p]) => p)).size === added.length);
}

/* ---------------- export / import ---------------- */

{
  const io = await import('../scripts/settings-io.js');
  const check = (name, cond, info = '') => { if (!cond) fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  Settings file: ${name}${info ? ` (${info})` : ''}`); };
  const exp = io.buildExport({ enabled: true, priority: 'aa', matchMode: 'trigger', overrides: [{ match: ' witch-bolt ', priority: 'blfx' }, { match: '', priority: 'aa' }], debug: true }, { version: '14.5.0', user: 'GM', date: new Date('2026-11-28T12:00:00Z') });
  const mod = exp.modules['niks-animation-dedupe'];
  check('export format 2, grouped by module', exp.format === 2 && mod.version === '14.5.0' && exp.exportedAt === '2026-11-28T12:00:00.000Z');
  check('export keeps world settings only, cleans entries', !('debug' in mod.settings) && JSON.stringify(mod.settings.overrides) === '[{"match":"witch-bolt","priority":"blfx"}]');
  check('filename', io.exportFilename(new Date('2026-11-28T12:00:00Z')) === 'niks-animation-dedupe-settings-2026-11-28.json');
  check('round trip', JSON.stringify(io.readImport(JSON.parse(JSON.stringify(exp)))) === JSON.stringify(mod.settings));
  const mixed = io.readImport({ format: 2, modules: { 'niks-animation-dedupe': { settings: { enabled: 'yes', priority: 'blfx', matchMode: 'other', overrides: [{ match: 'x', priority: 'nope' }, null, { match: 'Bless', priority: 'aa' }] } }, 'niks-foundry-tweaks': { settings: { a: 1 } } } });
  check('import drops invalid values', JSON.stringify(mixed) === '{"priority":"blfx","overrides":[{"match":"Bless","priority":"aa"}]}', JSON.stringify(mixed));
  const none = io.readImport({ format: 2, modules: { 'niks-animation-dedupe': { settings: { priority: 'none', overrides: [{ match: 'Fireball', priority: 'none' }] } } } });
  check('None kept for entries, not for the global priority', JSON.stringify(none) === '{"overrides":[{"match":"Fireball","priority":"none"}]}', JSON.stringify(none));
  check('import rejects other files', io.readImport({ format: 2, modules: { 'niks-foundry-tweaks': { settings: {} } } }) === null && io.readImport({ module: 'x' }) === null && io.readImport(null) === null);
}

console.log(`\n${fail ? `${fail} FAILED` : 'All passed'}`);
process.exit(fail ? 1 : 0);
