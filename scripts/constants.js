/** Ids and small helpers shared by every part of the module. */

export const ID = 'niks-animation-dedupe';
export const BLFX = 'boss-loot-assets-premium';
export const AA = 'autoanimations';

export const log = (...args) => {
  if (game.settings.get(ID, 'debug')) console.log(`${ID} |`, ...args);
};

/** "Same activity" mode: animations at different moments of one activity count as duplicates. */
export const sameActivityMode = () => game.settings.get(ID, 'matchMode') !== 'trigger';
