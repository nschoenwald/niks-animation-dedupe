# Nik's Animation Dedupe

[![Latest Downloads](https://img.shields.io/github/downloads/nschoenwald/niks-animation-dedupe/latest/module.zip?label=latest%20downloads)](https://github.com/nschoenwald/niks-animation-dedupe/releases/latest)
[![Total Downloads](https://img.shields.io/github/downloads/nschoenwald/niks-animation-dedupe/module.zip?label=total%20downloads)](https://github.com/nschoenwald/niks-animation-dedupe/releases)

Use Automated Animations and Boss Loot FX together without seeing two animations for one action. When both would
animate the same item, effect or condition, only the module you give priority plays (Boss Loot FX by default).
Everything it doesn't animate still gets the other module's animation, so you can keep both setups complete.

- Foundry VTT 14.371 or later
- D&D 5e 6.1.2 or later
- Requires [Automated Animations](https://github.com/theripper93/autoanimations) and Boss Loot FX
  (BLFX Animation Editor Premium)

## Installation

In Foundry, go to **Add-on Modules → Install Module** and paste this manifest URL:

```
https://github.com/nschoenwald/niks-animation-dedupe/releases/latest/download/module.json
```

## Boss Loot FX first (default)

Automated Animations is skipped when Boss Loot FX will play:

- an animation you made for the item in the BLFX Animation Editor,
- a BLFX automatic animation: weapons by their base weapon (so a *Flame Tongue Longsword* counts as a longsword),
  spells and features by name, Boss Loot items, and your entries in the BLFX Custom Auto-Rec list,
- a BLFX animation for an effect, such as the glow of *Bless*, matched to the spell or feature it comes from,
- a BLFX condition animation (Blinded, Charmed, Poisoned and the other conditions BLFX animates).

Boss Loot FX's own switches are respected: if its automatic animations or condition animations are turned off, or
automatic animations are turned off for an activity, Automated Animations plays as usual.

## Automated Animations first

Boss Loot FX is skipped when Automated Animations will play:

- an animation set on the item or activity in its Automated Animations menu,
- an animation from the Automated Animations Global Menu that matches the activity or item name, the same way
  Automated Animations finds it (including exact matches and excluded terms),
- an Automated Animations effect animation for the effect or condition, matched by its name.

Automated Animations' own switches are respected: animations turned off on an item or activity, the Global Menu or
effect animations turned off in its settings, or all animations turned off. Its *play on damage* setting decides
whether it animates the attack or the damage roll.

Boss Loot FX animations that Automated Animations never plays, such as on saving throws or when damage is taken,
always play.

## Prepared animations (Nik's Sequencer)

With [Nik's Sequencer](https://github.com/nschoenwald/niks-sequencer), animations are prepared for the GPU in quiet
moments (its setting *Prepare Animations in the Background*). A prepared animation plays without the computer decoding
its video, which helps slower computers most when several effects fire at once. This module tells it which animations
your table is likely to see, from the module that plays first for each item, most important first:

1. the looping animations of your own characters' spells and features (for example the circling spirits of
   *Spirit Guardians*, *Aura of Vitality*, auras and effect animations that stay on a token),
2. those of the other player characters,
3. those of the NPCs on the scene you are viewing,
4. the one-shot animations of your own characters (casts, projectiles, explosions and impacts, such as *Fireball*),
5. those of the other player characters.

One-shot animations are limited to 60 files, and an animation with many variants (a random colour, or a ranged
attack in every length) is left out, since each prepared file takes a few MB of the browser's storage. With the
original Sequencer nothing changes.

## How it works

The module reads both modules' own animation lists and settings while you play, so new animations and changes to
your menus are picked up without an update. If an update of either module ever changes how it works inside, this
module stops interfering and both play as usual.

It also works around a Boss Loot FX bug: line animations (breath weapons, Lightning Bolt and others) that Boss Loot FX
has no version of for a line's length, such as a 60 ft Acid Breath, play the closest length that exists instead of
nothing.

## Settings

- **Prevent double animations**: turns the module on and off.
- **Priority**: which module plays when both would animate the same thing: *Boss Loot FX* (default) or
  *Automated Animations*.
- **Priority by name**: choose the module that plays for single animations, overriding *Priority* for them, or *None*
  to turn an animation off in both modules. Only the GM can edit it.
  - *Animations both modules have*: every Boss Loot FX automatic animation (spells and features by identifier, weapons
    by base item, conditions) for which your Automated Animations Global Menu has an entry with the same name. It is
    built in your world each time the window opens. Each row shows what both modules animate and switches between
    *Default*, *BLFX*, *A-A* and *None*. Search by name, filter by type (spells, weapons, features, conditions…) and by what is
    animated (attack, damage, cast, template, aura, effect, summon), show only the changed rows, and set all rows the
    filter shows at once. *Include single-module animations* also lists what only one module animates: Boss Loot FX
    animations without a Global Menu entry, and Global Menu entries Boss Loot FX has no animation for, for example to
    set them to *None*. A Global Menu entry row is saved as `aa:<entry name>` and applies to everything that entry
    animates (A-A matches names that contain the entry's name). Rows you have set are always listed.
  - *Other names*: anything else, by name (*Witch Bolt*, *Hexenblitz*) or identifier (*witch-bolt*); case, spaces and
    hyphens don't matter. For effects and conditions, the effect's name, its status (*poisoned*) or the item it comes
    from all match. Each entry picks *Boss Loot FX*, *Automated Animations* or *None*. These win over the list.
  - *More*: export this module's settings to a file, import them again (in another world, for example), or set all
    animations back to default. The file uses the same format as the Nik's Tweaks settings export.
- **What counts as a duplicate**:
  - *Same activity* (default): the other module is skipped if the module with priority animates the activity at any
    moment: attack, damage, use, template or summon. This also covers one module playing on the attack roll and the
    other on the damage roll. An effect counts as part of the activity that applies it: Boss Loot FX animates *Witch
    Bolt* through its lingering *Sustained Lightning* effect, so Automated Animations' Witch Bolt animation on the
    attack is skipped too.
  - *Same moment only*: the other module is skipped only if both would animate that exact moment, and effects are
    only compared with effects.

  Conditions such as Poisoned are always compared with each other only.
- **Debug logging**: writes every skipped and allowed animation to the browser console.

## Modules by Nik

All modules by Nik, with what they do: **[nschoenwald.github.io](https://nschoenwald.github.io/)**

## License

MIT
