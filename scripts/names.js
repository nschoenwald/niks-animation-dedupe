/** "Witch Bolt", "witch bolt" and "witch-bolt" all compare equal; non-Latin letters are kept. */
export const normalizeName = s => String(s ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '-');
