/**
 * Nik's Animation Dedupe
 *
 * Makes sure Automated Animations (A-A) and Boss Loot FX (BLFX) never both animate the same thing. This file has the
 * settings and connects to both modules; decision.js decides who plays:
 *
 * - A-A's "AutomatedAnimations-WorkflowStart" hook is vetoed (clonedData.stopWorkflow) whenever A-A is to be skipped.
 * - BlfxMacroExecutor's entry points (callMacro, callAoeMacro, callConditionMacro) are wrapped and return early
 *   whenever BLFX is to be skipped.
 */

import { aaWillAnimate, aaWillAnimateEffect, onSettingChange } from './aa.js';
import OverridesConfig from './apps/overrides-config.js';
import { collectSpritesheetFiles, oneShotAnimationPaths, persistentAnimationPaths } from './background-preparation.js';
import { blfx, blfxWillAnimate, blfxWillAnimateEffect, loadBlfx } from './blfx.js';
import { AA, BLFX, ID, log } from './constants.js';
import { aaSkipReason, blfxSkipReason } from './decision.js';
import { listDuplicates } from './duplicates.js';
import { priorityFor } from './priority.js';

// Adding the characters' animations to Nik's Sequencer's background preparation is switched off for now (14.8.2), the
// code is kept. Set to true to bring it back, together with PREPARATION_ENABLED in Sequencer's preparer.
const BACKGROUND_PREPARATION = false;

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

  if (!(await loadBlfx())) {
    if (game.user.isGM) ui.notifications.warn('NAD.Notifications.BlfxUnreadable', { localize: true });
    return;
  }

  for (const hook of ['createSetting', 'updateSetting', 'deleteSetting']) Hooks.on(hook, onSettingChange);
  Hooks.on('AutomatedAnimations-WorkflowStart', onWorkflowStart);
  wrapBlfx(blfx.BlfxMacroExecutor);
  if (BACKGROUND_PREPARATION) Hooks.on('sequencer.collectSpritesheetFiles', collectSpritesheetFiles);
  game.modules.get(ID).api = {
    blfxWillAnimate, blfxWillAnimateEffect, aaWillAnimate, aaWillAnimateEffect, priorityFor, listDuplicates,
    persistentAnimationPaths,
    oneShotAnimationPaths,
  };
  console.log(`${ID} | Ready.`);
});

const REASONS = { none: 'set to None', blfx: 'BLFX animates this', aa: 'A-A animates this' };

/* -------------------------------------------- */
/*  A-A hook                                    */
/* -------------------------------------------- */

function onWorkflowStart(data, animationData) {
  if (!animationData) return; // A-A has nothing to play anyway
  if (!game.settings.get(ID, 'enabled')) return;

  // A-A awaits these before checking stopWorkflow, which lets the check be async.
  (data.deferrals ??= []).push(
    aaSkipReason(data)
      .then(reason => {
        if (reason) data.stopWorkflow = true;
        log(reason ? `Skipping A-A (${REASONS[reason]}):` : 'Allowing A-A:', data.item?.name, data);
      })
      .catch(err => console.warn(`${ID} | Check failed, letting Automated Animations play.`, err))
  );
}

/* -------------------------------------------- */
/*  BLFX wrapper                                */
/* -------------------------------------------- */

/**
 * Wrap BLFX's three entry points. hooks.js calls them as BlfxMacroExecutor.callMacro(...), so
 * replacing the static methods on the shared class reaches every BLFX trigger.
 */
function wrapBlfx(X) {
  for (const name of ['callMacro', 'callAoeMacro', 'callConditionMacro']) {
    const original = X[name];
    if (typeof original !== 'function') {
      console.warn(`${ID} | BLFX ${name} not found; it can't be skipped.`);
      continue;
    }
    X[name] = async function (args = {}) {
      if (game.settings.get(ID, 'enabled')) {
        try {
          const reason = await blfxSkipReason(name, args);
          if (reason) {
            log(`Skipping BLFX (${REASONS[reason]}):`, args.item?.name ?? args.effect?.name, args.trigger ?? name, args);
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
