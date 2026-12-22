import { normalizeName } from '../names.js';
import { MODULE_ID as ID, EXPORTED_KEYS, buildExport, exportFilename, readImport } from '../settings-io.js';
import {
  applyFilter, chipCounts, countRows, emptyFilter, isFiltered, markRow, readOverrides, setAll, setShown,
} from './overrides-list.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const CHOICES = { blfx: 'NAD.Settings.Priority.Blfx', aa: 'NAD.Settings.Priority.AA' };
/** Choices of a single entry: the global ones plus None (neither module plays). */
const ENTRY_CHOICES = { ...CHOICES, none: 'NAD.Overrides.Choice.NoneLong' };

const TYPES = {
  spell: 'fa-solid fa-wand-sparkles',
  weapon: 'fa-solid fa-sword',
  feat: 'fa-solid fa-star',
  consumable: 'fa-solid fa-flask',
  equipment: 'fa-solid fa-shield-halved',
  custom: 'fa-solid fa-gem',
  condition: 'fa-solid fa-person-rays',
  aa: 'fa-solid fa-film',
};

const TAGS = {
  attack: 'fa-solid fa-crosshairs',
  damage: 'fa-solid fa-burst',
  use: 'fa-solid fa-hand-sparkles',
  template: 'fa-solid fa-shapes',
  aura: 'fa-solid fa-circle-dot',
  effect: 'fa-solid fa-sparkles',
  summon: 'fa-solid fa-ghost',
  preset: 'fa-solid fa-wand-magic-sparkles',
};

const SHOW = ['all', 'changed', 'default', 'blfx', 'aa', 'none'];

/**
 * "Priority by name": which module plays for single animations, overriding the global Priority setting.
 * - Tab "Animations both modules have": rows from the module API's listDuplicates() (built in the world from BLFX's
 *   animation list and A-A's live Global Menu), each Default / BLFX / A-A / None, with search, type and animation filters,
 *   a choice filter and "set shown to". None: neither module plays it. A toggle adds the animations only one module
 *   has (listDuplicates({ single: true }): BLFX keys without an A-A entry, A-A entries as "aa:<label>").
 * - Tab "Other names": free entries for anything the list doesn't cover.
 * - Footer: export / import of this module's settings (Nik's Tweaks format), set all to default, save.
 * Both tabs save to the one `overrides` setting as {match, priority}; list rows only when not Default.
 */
export default class OverridesConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${ID}-overrides`,
    tag: 'form',
    classes: ['nad-overrides-config'],
    window: {
      title: 'NAD.Overrides.Title',
      icon: 'fa-solid fa-list',
      resizable: true,
    },
    position: { width: 860, height: 780 },
    form: {
      handler: OverridesConfig.#onSubmit,
      closeOnSubmit: true,
    },
    actions: {
      tab: OverridesConfig.#onTab,
      chip: OverridesConfig.#onChip,
      clearFilters: OverridesConfig.#onClearFilters,
      setShown: OverridesConfig.#onSetShown,
      add: OverridesConfig.#onAdd,
      remove: OverridesConfig.#onRemove,
      toggleMore: OverridesConfig.#onToggleMore,
      exportSettings: OverridesConfig.#onExport,
      importSettings: OverridesConfig.#onImport,
      resetAll: OverridesConfig.#onResetAll,
    },
  };

  static PARTS = {
    body: { template: `modules/${ID}/templates/overrides-config.hbs`, scrollable: ['.nad-list', '.nad-override-list'] },
    footer: { template: `modules/${ID}/templates/overrides-footer.hbs` },
  };

  /** Filter state survives re-renders (e.g. after an import). */
  #filter = emptyFilter();
  #tab = 'list';

  /** @override */
  async _prepareContext(options) {
    const loc = key => game.i18n.localize(key);
    const global = game.settings.get(ID, 'priority');
    const globalLabel = loc(CHOICES[global] ?? CHOICES.blfx);
    const stored = (game.settings.get(ID, 'overrides') ?? []).filter(o => o?.match && o.priority in ENTRY_CHOICES);

    let duplicates = [];
    try {
      duplicates = game.modules.get(ID).api?.listDuplicates?.({ single: true }) ?? [];
    } catch (err) {
      console.warn(`${ID} | Could not list the animations both modules have.`, err);
    }
    const listKeys = new Set(duplicates.map(d => normalizeName(d.key)));
    const savedByKey = new Map();
    for (const o of stored) if (!savedByKey.has(normalizeName(o.match))) savedByKey.set(normalizeName(o.match), o.priority);

    const tagLabel = tag => loc(`NAD.Overrides.Tag.${tag}`);
    const typeLabel = type => loc(`NAD.Overrides.Type.${type}`);
    const choiceLabels = [
      { value: '', cls: 'default', label: loc('NAD.Overrides.Choice.Default'), tooltip: game.i18n.format('NAD.Overrides.Choice.DefaultTooltip', { global: globalLabel }) },
      { value: 'blfx', cls: 'blfx', label: loc('NAD.Overrides.Choice.Blfx'), tooltip: loc(CHOICES.blfx) },
      { value: 'aa', cls: 'aa', label: loc('NAD.Overrides.Choice.AA'), tooltip: loc(CHOICES.aa) },
      { value: 'none', cls: 'none', label: loc('NAD.Overrides.Choice.None'), tooltip: loc('NAD.Overrides.Choice.NoneTooltip') },
    ];
    const typeOrder = Object.keys(TYPES);

    const rows = duplicates
      .map((d, index) => {
        const priority = savedByKey.get(normalizeName(d.key)) ?? '';
        const categories = d.categories ?? [d.category];
        const categoryLabel = categories.map(typeLabel).join(', ');
        const blfxTags = (d.blfxTags ?? []).map(tagLabel);
        const aaTag = d.aaMenu ? loc(`NAD.Overrides.AAMenu.${d.aaMenu}`) : '';
        const source = d.source ?? 'both';
        return {
          ...d,
          source,
          single: source !== 'both',
          sourceHint: source === 'both' ? '' : loc(`NAD.Overrides.List.Only.${source}`),
          priority,
          categoryLabel,
          icon: TYPES[d.category] ?? 'fa-solid fa-circle',
          blfxTags,
          aaTag,
          categoriesAttr: categories.join(' '),
          tagsAttr: (d.tags ?? []).join(' '),
          radioName: `nad-choice-${index}`,
          search: [d.name, d.key, d.aa, categoryLabel, aaTag, ...blfxTags].join(' ').toLowerCase(),
          choices: choiceLabels.map(c => ({ ...c, checked: c.value === priority })),
        };
      })
      .sort((a, b) => typeOrder.indexOf(a.category) - typeOrder.indexOf(b.category) || a.name.localeCompare(b.name));

    const count = fn => rows.filter(fn).length;
    return {
      rootId: this.id,
      tab: this.#tab,
      globalLabel,
      duplicates: rows,
      hasSingle: rows.some(r => r.single),
      showOptions: SHOW.map(value => ({ value, label: loc(`NAD.Overrides.List.ShowOption.${value}`) })),
      typeFilters: Object.entries(TYPES)
        .map(([value, icon]) => ({ value, icon, label: typeLabel(value), count: count(r => (r.categories ?? [r.category]).includes(value)) }))
        .filter(f => f.count),
      tagFilters: Object.entries(TAGS)
        .map(([value, icon]) => ({
          value, icon, label: tagLabel(value), hint: loc(`NAD.Overrides.TagHint.${value}`),
          count: count(r => r.tags?.includes(value)),
        }))
        .filter(f => f.count),
      choiceLabels,
      rows: stored.filter(o => !listKeys.has(normalizeName(o.match))).map(o => ({ match: o.match, priority: o.priority })),
      choices: ENTRY_CHOICES,
      // A new free entry starts with the module the global setting doesn't pick.
      newPriority: global === 'aa' ? 'blfx' : 'aa',
    };
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // The form element survives re-renders, so its listeners are added once.
    this.element.addEventListener('input', event => {
      if (event.target.matches('.nad-filter')) {
        this.#filter.query = event.target.value;
        this.#refresh();
      }
    });
    this.element.addEventListener('change', event => {
      const target = event.target;
      if (target.matches('.nad-show')) {
        this.#filter.show = target.value;
        this.#refresh();
      } else if (target.matches('.nad-single')) {
        this.#filter.single = target.checked;
        this.#refresh();
      } else if (target.matches('.nad-row input[type="radio"]')) {
        markRow(target.closest('.nad-row'));
        // The row stays visible while it is being changed, even if the choice filter would hide it now.
        this.#refreshCounts();
      } else if (target.matches('.nad-import-input')) {
        this.#onFileSelected(target);
      }
    });
    this.element.addEventListener('keydown', event => {
      // Enter in the search box would submit the form: save and close the window.
      if (event.key === 'Enter' && event.target.matches('.nad-filter')) event.preventDefault();
      if (event.key === 'Escape' && !this.element.querySelector('.nad-more-pop')?.hidden) {
        event.stopPropagation();
        this.#setMore(false);
      }
    });
    this.element.addEventListener('pointerdown', event => {
      if (!event.target.closest('.nad-more')) this.#setMore(false);
    });
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    // Restore the filter controls after a re-render.
    const search = this.element.querySelector('.nad-filter');
    if (search) search.value = this.#filter.query;
    const show = this.element.querySelector('.nad-show');
    if (show) show.value = this.#filter.show;
    const single = this.element.querySelector('.nad-single');
    if (single) single.checked = this.#filter.single;
    for (const chip of this.element.querySelectorAll('.nad-chip')) {
      chip.setAttribute('aria-pressed', String(this.#filter[chip.dataset.group].has(chip.dataset.value)));
    }
    this.#refresh();
  }

  /** Apply the filter, then update the counters. */
  #refresh() {
    const list = this.element.querySelector('[data-panel="list"]');
    if (!list) return;
    const { shown, total } = applyFilter(list, this.#filter);
    const listCount = this.element.querySelector('.nad-list-count');
    if (listCount) listCount.textContent = String(total);
    const counts = chipCounts(list, this.#filter.single);
    for (const chip of list.querySelectorAll('.nad-chip')) {
      const n = counts[chip.dataset.group].get(chip.dataset.value) ?? 0;
      chip.querySelector('.nad-chip-count').textContent = String(n);
      // A chip that is on stays, so it can be turned off again.
      chip.hidden = !n && chip.getAttribute('aria-pressed') !== 'true';
    }
    const showing = list.querySelector('.nad-showing');
    if (showing) showing.textContent = game.i18n.format('NAD.Overrides.List.Showing', { shown, total });
    const empty = list.querySelector('.nad-table .nad-empty');
    if (empty) empty.hidden = shown > 0 || !total;
    list.querySelector('.nad-clear')?.toggleAttribute('hidden', !isFiltered(this.#filter));
    for (const button of list.querySelectorAll('[data-action="setShown"]')) button.disabled = !shown;
    this.#refreshCounts();
  }

  #refreshCounts() {
    const { set, dirty } = countRows(this.element);
    const freeBadge = this.element.querySelector('.nad-free-count');
    if (freeBadge) freeBadge.textContent = String(this.element.querySelectorAll('.nad-override-list .nad-override').length);
    const pending = this.element.querySelector('.nad-pending');
    if (pending) {
      const parts = [game.i18n.format('NAD.Overrides.Footer.Set', { count: set })];
      if (dirty) parts.push(game.i18n.format('NAD.Overrides.Footer.Unsaved', { count: dirty }));
      pending.textContent = parts.join(' · ');
      pending.classList.toggle('nad-has-unsaved', dirty > 0);
    }
  }

  #refreshFreeEmpty() {
    const empty = !this.element.querySelector('.nad-override-list .nad-override');
    this.element.querySelector('.nad-override-empty').hidden = !empty;
    this.#refreshCounts();
  }

  #setMore(open) {
    const pop = this.element.querySelector('.nad-more-pop');
    if (!pop || pop.hidden === !open) return;
    pop.hidden = !open;
    this.element.querySelector('.nad-more-toggle')?.setAttribute('aria-expanded', String(open));
    if (open) pop.querySelector('button')?.focus();
  }

  /* -------------------------------------------- */
  /*  Actions                                     */
  /* -------------------------------------------- */

  static #onTab(event, target) {
    this.#tab = target.dataset.tab;
    for (const tab of this.element.querySelectorAll('.nad-tab')) {
      const active = tab.dataset.tab === this.#tab;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    }
    for (const panel of this.element.querySelectorAll('.nad-panel')) panel.hidden = panel.dataset.panel !== this.#tab;
  }

  static #onChip(event, target) {
    const set = this.#filter[target.dataset.group];
    const value = target.dataset.value;
    if (set.has(value)) set.delete(value);
    else set.add(value);
    target.setAttribute('aria-pressed', String(set.has(value)));
    this.#refresh();
  }

  static #onClearFilters() {
    this.#filter = emptyFilter({ single: this.#filter.single });
    const search = this.element.querySelector('.nad-filter');
    if (search) search.value = '';
    const show = this.element.querySelector('.nad-show');
    if (show) show.value = 'all';
    for (const chip of this.element.querySelectorAll('.nad-chip')) chip.setAttribute('aria-pressed', 'false');
    this.#refresh();
  }

  static #onSetShown(event, target) {
    setShown(this.element.querySelector('[data-panel="list"]'), target.dataset.value);
    this.#refresh();
  }

  static #onAdd() {
    const row = this.element.querySelector('template.nad-override-template').content.firstElementChild.cloneNode(true);
    this.element.querySelector('.nad-override-list').append(row);
    this.#refreshFreeEmpty();
    row.querySelector('input').focus();
  }

  static #onRemove(event, target) {
    target.closest('.nad-override').remove();
    this.#refreshFreeEmpty();
  }

  static #onToggleMore() {
    this.#setMore(this.element.querySelector('.nad-more-pop')?.hidden ?? false);
  }

  static async #onResetAll() {
    this.#setMore(false);
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: { title: 'NAD.Overrides.Reset.Title' },
      content: `<p>${game.i18n.localize('NAD.Overrides.Reset.Content')}</p>`,
      modal: true,
    });
    if (!confirmed) return;
    setAll(this.element, '');
    this.#refresh();
  }

  /** Export what the window shows (unsaved choices included) plus the module's other world settings. */
  static #onExport() {
    this.#setMore(false);
    const settings = {};
    for (const key of EXPORTED_KEYS) settings[key] = game.settings.get(ID, key);
    settings.overrides = readOverrides(this.element);
    const payload = buildExport(settings, { version: game.modules.get(ID)?.version ?? '', user: game.user.name });
    const filename = exportFilename();
    foundry.utils.saveDataToFile(JSON.stringify(payload, null, 2), 'application/json', filename);
    ui.notifications.info(game.i18n.format('NAD.Overrides.Export.Done', { filename }));
  }

  static #onImport() {
    this.#setMore(false);
    if (!game.user.can('SETTINGS_MODIFY')) {
      ui.notifications.error('NAD.Overrides.Import.NoPermission', { localize: true });
      return;
    }
    const input = this.element.querySelector('.nad-import-input');
    if (!input) return;
    input.value = '';
    input.click();
  }

  async #onFileSelected(input) {
    const file = input.files?.[0];
    if (!file) return;
    let values = null;
    try {
      values = readImport(JSON.parse(await foundry.utils.readTextFromFile(file)));
    } catch (err) {
      console.warn(`${ID} | Could not read ${file.name}.`, err);
    }
    if (!values) {
      ui.notifications.error(game.i18n.format('NAD.Overrides.Import.Invalid', { filename: file.name }));
      return;
    }

    const entries = values.overrides?.length ?? 0;
    const others = Object.keys(values).filter(k => k !== 'overrides').length;
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: { title: 'NAD.Overrides.Import.Title' },
      content: `<p>${game.i18n.format('NAD.Overrides.Import.Content', { filename: foundry.utils.escapeHTML(file.name), entries, others })}</p>`,
      modal: true,
    });
    if (!confirmed) return;

    for (const [key, value] of Object.entries(values)) {
      if (!foundry.utils.objectsEqual({ v: game.settings.get(ID, key) }, { v: value })) await game.settings.set(ID, key, value);
    }
    ui.notifications.info(game.i18n.format('NAD.Overrides.Import.Done', { filename: file.name }));
    this.render();
  }

  static async #onSubmit(event, form) {
    await game.settings.set(ID, 'overrides', readOverrides(form));
  }
}
