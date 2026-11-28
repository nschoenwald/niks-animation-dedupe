import { normalizeName } from '../names.js';

const ID = 'niks-animation-dedupe';
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const CHOICES = { blfx: 'NAD.Settings.Priority.Blfx', aa: 'NAD.Settings.Priority.AA' };
const CATEGORIES = ['spell', 'weapon', 'feat', 'consumable', 'equipment', 'custom', 'condition'];

/**
 * Per-name priority, overriding the global Priority setting.
 * - Animations both modules have (from the module API's listDuplicates()), each with Default / BLFX / A-A.
 * - Other names: free entries for anything the list doesn't cover.
 * Both are saved to the one `overrides` setting as {match, priority}; duplicate rows only when not Default.
 */
export default class OverridesConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${ID}-overrides`,
    tag: 'form',
    classes: ['nad-overrides-config'],
    window: {
      title: 'NAD.Overrides.Title',
      icon: 'fa-solid fa-list',
      contentClasses: ['standard-form'],
      resizable: true,
    },
    position: { width: 600, height: 720 },
    form: {
      handler: OverridesConfig.#onSubmit,
      closeOnSubmit: true,
    },
    actions: {
      add: OverridesConfig.#onAdd,
      remove: OverridesConfig.#onRemove,
      resetAll: OverridesConfig.#onResetAll,
    },
  };

  static PARTS = {
    body: { template: `modules/${ID}/templates/overrides-config.hbs`, scrollable: ['', '.nad-duplicate-list'] },
    footer: { template: 'templates/generic/form-footer.hbs' },
  };

  /** @override */
  async _prepareContext(options) {
    const loc = key => game.i18n.localize(key);
    const global = game.settings.get(ID, 'priority');
    const globalLabel = loc(CHOICES[global] ?? CHOICES.blfx);
    const stored = (game.settings.get(ID, 'overrides') ?? []).filter(o => o?.match && o.priority in CHOICES);

    let duplicates = [];
    try {
      duplicates = game.modules.get(ID).api?.listDuplicates?.() ?? [];
    } catch (err) {
      console.warn(`${ID} | Could not list the animations both modules have.`, err);
    }
    const dupKeys = new Set(duplicates.map(d => normalizeName(d.key)));
    const storedByKey = new Map();
    for (const o of stored) if (!storedByKey.has(normalizeName(o.match))) storedByKey.set(normalizeName(o.match), o.priority);

    const rows = duplicates
      .map(d => {
        const categoryLabel = loc(`NAD.Overrides.Category.${d.category}`);
        return {
          ...d,
          categoryLabel,
          priority: storedByKey.get(normalizeName(d.key)) ?? '',
          search: `${d.name} ${d.key} ${d.aa} ${categoryLabel}`.toLowerCase(),
          order: CATEGORIES.indexOf(d.category),
        };
      })
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

    return {
      duplicates: rows,
      changedCount: rows.filter(r => r.priority).length,
      dupChoices: {
        '': game.i18n.format('NAD.Overrides.Duplicates.Default', { global: globalLabel }),
        blfx: loc(CHOICES.blfx),
        aa: loc(CHOICES.aa),
      },
      rows: stored.filter(o => !dupKeys.has(normalizeName(o.match))).map(o => ({ match: o.match, priority: o.priority })),
      choices: CHOICES,
      // A new free entry starts with the module the global setting doesn't pick.
      newPriority: global === 'aa' ? 'blfx' : 'aa',
      globalLabel,
      buttons: [{ type: 'submit', icon: 'fa-solid fa-floppy-disk', label: 'SETTINGS.Save' }],
    };
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // The form element survives re-renders, so its listeners are added once.
    this.element.addEventListener('input', event => {
      if (event.target.matches('.nad-filter')) this.#applyFilter();
    });
    this.element.addEventListener('change', event => {
      if (event.target.matches('.nad-duplicate select')) this.#refreshChanged();
    });
  }

  #applyFilter() {
    const query = this.element.querySelector('.nad-filter')?.value.trim().toLowerCase() ?? '';
    let shown = 0;
    for (const li of this.element.querySelectorAll('.nad-duplicate')) {
      const match = !query || li.dataset.search.includes(query);
      li.hidden = !match;
      if (match) shown++;
    }
    const empty = this.element.querySelector('.nad-filter-empty');
    if (empty) empty.hidden = shown > 0;
  }

  #refreshChanged() {
    const count = [...this.element.querySelectorAll('.nad-duplicate select')].filter(s => s.value).length;
    const el = this.element.querySelector('.nad-changed-count');
    if (el) el.textContent = game.i18n.format('NAD.Overrides.Duplicates.Changed', { count });
  }

  #refreshEmpty() {
    const empty = !this.element.querySelector('.nad-override-list .nad-override');
    this.element.querySelector('.nad-override-empty').hidden = !empty;
  }

  static #onAdd() {
    const row = this.element.querySelector('template.nad-override-template').content.firstElementChild.cloneNode(true);
    this.element.querySelector('.nad-override-list').append(row);
    this.#refreshEmpty();
    row.querySelector('input').focus();
  }

  static #onRemove(event, target) {
    target.closest('.nad-override').remove();
    this.#refreshEmpty();
  }

  static #onResetAll() {
    for (const select of this.element.querySelectorAll('.nad-duplicate select')) select.value = '';
    this.#refreshChanged();
  }

  static async #onSubmit(event, form) {
    const free = [...form.querySelectorAll('.nad-override-list .nad-override')]
      .map(li => ({
        match: li.querySelector('[name="match"]').value.trim(),
        priority: li.querySelector('[name="priority"]').value,
      }))
      .filter(r => r.match && r.priority in CHOICES);
    const duplicates = [...form.querySelectorAll('.nad-duplicate select')]
      .filter(select => select.value in CHOICES)
      .map(select => ({ match: select.dataset.key, priority: select.value }));
    // Free entries first: the first matching entry wins.
    await game.settings.set(ID, 'overrides', [...free, ...duplicates]);
  }
}
