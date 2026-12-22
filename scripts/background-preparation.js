/**
 * Background preparation (Nik's Sequencer)
 *
 * Nik's Sequencer prepares GPU spritesheets of animations in quiet moments, so playing them costs almost no CPU. It asks
 * other modules which files are worth preparing through the "sequencer.collectSpritesheetFiles" hook (on every client,
 * when it builds its list). This adds the animations the characters' items would play, from the module that plays
 * first: looping ones (converted on first use anyway, so preparing them avoids the stall) and, for player characters,
 * one-shot ones (Sequencer only uses a spritesheet for those once it is prepared). Plain Sequencer doesn't call the
 * hook, so then nothing happens. Switched off since 14.8.2, see BACKGROUND_PREPARATION in main.js.
 */

import { aaAnimation, aaFlags, aaMoments, aaOff, aaSetting, placesTemplate } from './aa.js';
import { ITEM_TRIGGERS, blfx, blfxWillAnimate } from './blfx.js';
import { AA, ID, log } from './constants.js';
import { priorityFor } from './priority.js';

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
  const winner = priorityFor(item);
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
      merge(aaEntryPaths(aaAnimation(effect, null, { activeEffect: true, flags })));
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
  return aaEntryPaths(aaAnimation(item, activity, { isTemplate: placesTemplate(activity) }));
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
