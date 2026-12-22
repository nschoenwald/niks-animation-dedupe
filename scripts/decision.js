/**
 * Who plays? The one place that combines priority (priority.js) with what each module would play (blfx.js, aa.js).
 * Both directions use it: main.js asks aaSkipReason() from A-A's hook and blfxSkipReason() from BLFX's entry points.
 *
 * A module only makes room for an animation the other one is really going to play. An activity and the effects it
 * applies can have different priorities ("Priority by name"), so "BLFX animates this activity through its effect"
 * only counts while that effect isn't set to A-A or None, and the other way round. Otherwise both would step aside.
 */

import { aaMoments, aaWillAnimateEffect, ammoOf } from './aa.js';
import { BLFX_CONDITIONS, ITEM_TRIGGERS, blfxWillAnimate, blfxWillAnimateEffect, originActivity, originItem } from './blfx.js';
import { BLFX, sameActivityMode } from './constants.js';
import { normalizeName } from './names.js';
import { priorityOf } from './priority.js';

// BLFX trigger → the A-A moment that would collide with it.
const MOMENT_OF_TRIGGER = {
  afterAttack: 'attack', afterThrown: 'attack', afterDamage: 'damage',
  afterItemUse: 'use', postUseActivity: 'use',
  createTemplate: 'template', destroyTemplate: 'template', afterSummon: 'summon',
};

/** @typedef {false|"none"|"blfx"|"aa"} SkipReason  Why a module is skipped: set to None, or the module that plays instead. */

const itemPriority = (item, activity, roll) => priorityOf([item], { activity, ammo: ammoOf(item, activity, roll) });
const effectPriority = (effect, item, activity) => priorityOf([effect, item], { activity });
const appliedEffects = activity => activity?.effects ?? [];

/**
 * A condition an item causes (Poisoned from Ray of Sickness) is an animation of its own, not part of the item's. An
 * effect named like its item (Hold Person, with the Paralyzed status) is the item's effect.
 */
function isCondition(effect, item) {
  const types = CONFIG.DND5E?.conditionTypes ?? {};
  return [...(effect?.statuses ?? [])].some(s => BLFX_CONDITIONS.has(s) || s in types)
    && normalizeName(effect.name) !== normalizeName(item?.name);
}

/** Same activity mode, for an activity BLFX has priority for: does BLFX play at any moment of it? */
async function blfxClaims(item, activity, roll) {
  if (await blfxWillAnimate(item, activity, ITEM_TRIGGERS, roll)) return true;
  return appliedEffects(activity).some(e => effectPriority(e.effect, item, activity) === 'blfx')
    && blfxWillAnimate(item, activity, ['afterActiveEffects']);
}

/** Same activity mode, for an activity A-A has priority for: does A-A play at any moment of it? */
function aaClaims(item, activity, roll) {
  return aaMoments(item, activity, roll).size > 0 || appliedEffects(activity).some(({ effect }) => effect
    && !isCondition(effect, item) && effectPriority(effect, item, activity) === 'aa' && aaWillAnimateEffect(effect));
}

/** Does BLFX end up playing the activity itself (not its effects)? */
async function blfxPlaysActivity(item, activity) {
  const priority = itemPriority(item, activity);
  if (priority === 'none' || (priority === 'aa' && aaClaims(item, activity))) return false;
  return blfxWillAnimate(item, activity, ITEM_TRIGGERS);
}

/** Does A-A end up playing the activity itself (not its effects)? */
async function aaPlaysActivity(item, activity) {
  const priority = itemPriority(item, activity);
  if (priority === 'none' || !aaMoments(item, activity).size) return false;
  return priority === 'aa' || !(await blfxClaims(item, activity));
}

/* -------------------------------------------- */

/** What was decided when an effect started, so its end is treated the same even if the priority changed meanwhile. */
const started = { aa: new Map(), blfx: new Map() };

/**
 * @param {object} data  The data of A-A's "AutomatedAnimations-WorkflowStart" hook
 * @returns {Promise<SkipReason>}
 */
export async function aaSkipReason(data) {
  if (!data.activeEffect) return aaItemSkipReason(data);
  const effect = data.item;
  // A-A only sets tieToDocuments when an effect starts (handleActiveEffects.js); it also runs when one ends.
  if (!data.tieToDocuments && started.aa.has(effect.uuid)) {
    const reason = started.aa.get(effect.uuid);
    started.aa.delete(effect.uuid);
    return reason;
  }
  const reason = await aaEffectSkipReason(effect);
  if (data.tieToDocuments && effect.uuid) started.aa.set(effect.uuid, reason);
  return reason;
}

async function aaEffectSkipReason(effect) {
  const origin = await originItem(effect);
  const item = origin instanceof Item ? origin : effect.parent instanceof Item ? effect.parent : null;
  const activity = origin instanceof Item ? await originActivity(origin, effect) : null;
  const priority = effectPriority(effect, item, activity);
  if (priority === 'none') return 'none';
  if (priority === 'aa') return false;
  if (await blfxWillAnimateEffect(effect, { withActivity: false })) return 'blfx';
  if (!sameActivityMode() || !activity || isCondition(effect, item)) return false;
  return (await blfxPlaysActivity(item, activity)) && 'blfx';
}

async function aaItemSkipReason(data) {
  const item = data.item;
  const activity = data.activity ?? null;
  const roll = data.rollAttackHook?.roll;
  const priority = itemPriority(item, activity, roll);
  if (priority === 'none') return 'none';
  if (priority === 'aa') return false;
  if (sameActivityMode()) return (await blfxClaims(item, activity, roll)) && 'blfx';

  let triggers = ITEM_TRIGGERS;
  if (data.rollAttackHook) triggers = ['afterAttack']; // BLFX itself turns this into afterThrown for a thrown attack
  else if (data.rollDamageHook) triggers = ['afterDamage'];
  else if (data.isTemplate) triggers = ['createTemplate'];
  else if (data.useItemHook) triggers = ['afterItemUse', 'postUseActivity'];
  else if (activity?.type === 'summon') triggers = ['afterSummon'];
  return (await blfxWillAnimate(item, activity, triggers, roll)) && 'blfx';
}

/**
 * @param {"callMacro"|"callAoeMacro"|"callConditionMacro"} entryPoint  The BlfxMacroExecutor method
 * @param {object} args  Its arguments
 * @returns {Promise<SkipReason>}
 */
export async function blfxSkipReason(entryPoint, args) {
  const { effect, trigger } = args;
  if (trigger === 'deleteActiveEffects') {
    // The end of an effect BLFX started has to run: some macros give the token its size or movement back. They keep
    // the original values in a flag on the effect, which also tells after a reload.
    const reason = started.blfx.get(effect?.uuid);
    started.blfx.delete(effect?.uuid);
    if (reason !== undefined) return reason;
    if (effect?.flags?.[BLFX]?.blfxCustom) return false;
  }
  const reason = await blfxStartSkipReason(entryPoint, args);
  if (trigger === 'afterActiveEffects' && effect?.uuid) started.blfx.set(effect.uuid, reason);
  return reason;
}

async function blfxStartSkipReason(entryPoint, { item, activity, effect, trigger, roll }) {
  const source = item ?? (effect?.parent instanceof Item ? effect.parent : null);
  const attackRoll = trigger === 'afterAttack' ? roll : undefined;
  const priority = effect ? effectPriority(effect, source, activity) : itemPriority(source, activity, attackRoll);
  if (priority === 'none') return 'none';
  if (priority === 'blfx') return false;

  if (entryPoint === 'callConditionMacro') return aaWillAnimateEffect(effect) && 'aa';
  if (trigger === 'afterActiveEffects' || trigger === 'deleteActiveEffects') {
    return (aaWillAnimateEffect(effect) || (sameActivityMode() && await aaPlaysActivity(item, activity))) && 'aa';
  }
  const moment = MOMENT_OF_TRIGGER[trigger];
  if (!moment) return false; // saving throws, skills, formulas, combat, damage taken: A-A doesn't animate these
  if (!sameActivityMode()) return aaMoments(item, activity, attackRoll).has(moment) && 'aa';
  return aaClaims(item, activity, attackRoll) && 'aa';
}
