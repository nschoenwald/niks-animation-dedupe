/**
 * Export and import of this module's world settings.
 *
 * Same file format as Nik's Tweaks (format 2: settings grouped by module id), so a Nik's Tweaks import also accepts
 * these files and the other way round, each applying only the settings it knows.
 */
export const MODULE_ID = 'niks-animation-dedupe';

/** World settings that go into an export. The client setting "debug" stays personal. */
export const EXPORTED_KEYS = ['enabled', 'priority', 'matchMode', 'overrides'];

const VALID = {
  enabled: v => typeof v === 'boolean',
  priority: v => v === 'blfx' || v === 'aa',
  matchMode: v => v === 'activity' || v === 'trigger',
  overrides: v => Array.isArray(v),
};

/** An override entry may also pick neither module. */
const validOverridePriority = v => VALID.priority(v) || v === 'none';

/** Keep only well-formed override entries ({match, priority}), trimmed. */
export function cleanOverrides(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(o => o && typeof o.match === 'string' && o.match.trim() && validOverridePriority(o.priority))
    .map(o => ({ match: o.match.trim(), priority: o.priority }));
}

/**
 * @param {Record<string, any>} settings  Values by key (EXPORTED_KEYS).
 * @param {{version?: string, user?: string, date?: Date}} [meta]
 */
export function buildExport(settings, { version = '', user = '', date = new Date() } = {}) {
  const values = {};
  for (const key of EXPORTED_KEYS) if (key in settings) values[key] = key === 'overrides' ? cleanOverrides(settings[key]) : settings[key];
  return {
    format: 2,
    title: "Nik's Animation Dedupe Settings Export",
    exportedAt: date.toISOString(),
    exportedBy: user,
    modules: { [MODULE_ID]: { version, settings: values } },
  };
}

export const exportFilename = (date = new Date()) => `niks-animation-dedupe-settings-${date.toISOString().slice(0, 10)}.json`;

/**
 * This module's settings from an export file (this module's or a Nik's Tweaks export that contains it), checked.
 * @param {any} data  Parsed JSON.
 * @returns {Record<string, any>|null}  Valid values by key, or null when the file has none of this module's settings.
 */
export function readImport(data) {
  const raw = data?.format === 2 ? data.modules?.[MODULE_ID]?.settings : null;
  if (!raw || typeof raw !== 'object') return null;
  const values = {};
  for (const key of EXPORTED_KEYS) {
    if (!(key in raw) || !VALID[key](raw[key])) continue;
    values[key] = key === 'overrides' ? cleanOverrides(raw[key]) : raw[key];
  }
  return Object.keys(values).length ? values : null;
}
