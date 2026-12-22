// Apostrophes and slashes as in dnd5e's identifiers: "Hunter's Mark" → hunters-mark, "Enlarge/Reduce" → enlarge-reduce
const normalize = s => String(s ?? '').trim().toLowerCase().replace(/['’‘`´]/g, '').replace(/[\s_/\\|-]+/g, '-');

/** Prefix of an override that names an Automated Animations Global Menu entry ("aa:Sword") rather than a document. */
export const AA_ENTRY_PREFIX = 'aa:';

/**
 * "Witch Bolt", "witch bolt" and "witch-bolt" all compare equal, as do "Hunter's Mark" and "hunters-mark"; non-Latin
 * letters are kept.
 * "aa:Sword" and "AA: sword" compare equal too (an A-A entry key).
 */
export const normalizeName = s => {
  const entry = String(s ?? '').trim().match(/^aa:\s*(.*)$/is);
  return entry ? `${AA_ENTRY_PREFIX}${normalize(entry[1])}` : normalize(s);
};
