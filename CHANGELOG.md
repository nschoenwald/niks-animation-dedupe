# Changelog

All notable changes to Nik's Animation Dedupe are documented in this file.

## [14.9.0] - 2026-12-22
### Changed
- **Requirements**: Automated Animations 7.0.22 and Boss Loot FX 3.6.2 are now the minimum versions. The module's own fix for missing line animations (such as a 60 ft *Acid Breath*) is gone, because Boss Loot FX fixed this itself in 3.6.2.
- **Conditions**: A condition caused by an attack or spell, such as Poisoned from *Ray of Sickness*, is now only compared with other condition animations. Automated Animations can show it even when Boss Loot FX animated the attack.
- **Priority by name**: The tooltip of *None* now says that some Boss Loot FX animations also move or resize tokens, which *None* turns off too.
- If Boss Loot FX's animations can't be read, for example after a Boss Loot FX update, the GM now sees a warning.

### Fixed
- **No animation at all**: In several cases one module made room for an animation the other never played. Fixed for:
  - the Boss Loot FX *Animation Editor* setting turned off,
  - Automated Animations entries that exclude a type of item, such as *Shield* for the *Shield* spell,
  - an effect with a different *Priority by name* choice than its spell, such as *Witch Bolt* and its *Sustained Lightning*,
  - old Boss Loot FX template animations that no longer work in Foundry 14.
- **Double animations**: With Automated Animations first, animations it finds by the ammunition are now recognised.
- **Priority by name**: *Hunter's Mark*, *Bigby's Hand*, *Enlarge/Reduce* and other names with apostrophes or slashes are now listed under *Animations both modules have*, and their choices always apply. *Barkskin* and *Stoneskin* are listed there too.
- **Priority by name**: Choices for a Global Menu entry now also apply when Automated Animations finds it by the name of an activity.
- **Priority by name**: Pressing Enter in the search box no longer saves and closes the window.
- Changing the priority while an effect is active no longer stops Boss Loot FX from giving a token its size or movement back when the effect ends.

## [14.8.2] - 2026-12-14
### Changed
- **Prepared animations**: Switched off for now. The module no longer looks for the characters' animations after a scene loads and no longer tells Nik's Sequencer which ones to prepare. Animations already prepared in your browser are still used.

## [14.8.1] - 2026-12-14
### Changed
- **Requirements**: Foundry 14.371 and D&D 5e 6.1.2 are now the minimum versions.

### Fixed
- **Prepared animations**: Looking for the characters' animations no longer makes the game stutter for several seconds after a scene loads. The search is much faster and only works in short, quiet moments.

## [14.8.0] - 2026-12-11
### Added
- **Priority by name**: A new choice, *None*, turns an animation off in both Automated Animations and Boss Loot FX. It is available for every row of *Animations both modules have*, in *Set all shown to* and the *Show* filter, and for entries under *Other names* (for example to silence a condition animation). It only works while *Prevent double animations* is on.
- **Priority by name**: *Include single-module animations* also lists the animations only one module has: Boss Loot FX animations without an Automated Animations Global Menu entry, and Global Menu entries Boss Loot FX has no animation for. Set them to *None* to turn them off. A Global Menu entry's choice applies to everything that entry animates. Rows you have set are always listed.

## [14.7.0] - 2026-12-11
### Added
- **Prepared animations**: With Nik's Sequencer 4.3.2.n6 or later, the one-shot animations of the player characters' spells and attacks (casts, projectiles, explosions, impacts) are prepared as well, after the looping ones. Prepared animations play without the computer decoding a video, so big fights stutter less on slower computers. Animations with many variants are left out to keep the browser's storage use small.
- **Prepared animations**: Automated Animations' "projectile to template" presets (such as *Fireball*) and teleportation presets are now recognised.

## [14.6.0] - 2026-12-11
### Added
- **Prepared animations**: With Nik's Sequencer 4.3.2.n2 or later, the looping animations of your characters' spells and features (and those of the other player characters and the NPCs on the scene) are prepared in quiet moments, so casting *Spirit Guardians* or an aura doesn't stall slower computers. Only the animations of the module that plays first are prepared.

## [14.5.1] - 2026-11-30
### Changed
- **Foundry 14.371**: Verified with Foundry 14.371. Nothing else changes.

## [14.5.0] - 2026-11-28
### Added
- **Export and import settings**: Save this module's settings, including your *Priority by name* choices, to a file and load them again, for example in another world. Find it under *More* in the *Priority by name* window.
- **Filters in Priority by name**: Filter the list by type (spells, weapons, features, Boss Loot FX items, conditions) and by what is animated (attack, damage, cast or use, template, aura, effect, summon, preset), show only changed rows or rows set to one module, and set all rows the filter shows to *Default*, *BLFX* or *A-A* at once.

### Changed
- **Priority by name window redesigned**: Two tabs (*Animations both modules have* and *Other names*), one row per animation showing what each module animates, and a three-way switch instead of a dropdown. The window can be resized, and the footer shows how many rows are changed and not yet saved.

### Fixed
- **Priority by name**: The list can be scrolled again.
- **Priority by name**: Animations Boss Loot FX has under two types (such as *Web* as a spell and a feature) are one row now. Before, changing one row also changed the other.

## [14.4.0] - 2026-11-28
### Added
- **Priority by name lists every animation both modules have**: The window now lists each Boss Loot FX animation that your Automated Animations Global Menu also has, so you can switch single spells, weapons, features and conditions to either module without typing their names. Filter the list, see how many you changed, or set them all back to the default. Your own entries are kept under *Other names*.

### Changed
- **Priority by name**: Weapons also match by their base weapon (for example *longsword* for a *Longsword +1*).

## [14.3.0] - 2026-11-19
### Added
- **Priority by name**: Pick the module that plays for specific items, effects or conditions, overriding *Priority* for them. Open the list from the module settings and enter a name (for example *Witch Bolt*) or an identifier (*witch-bolt*). Effects and conditions also match by their status or by the item they come from.

## [14.2.0] - 2026-11-18
### Fixed
- **Boss Loot FX line animations not playing on some lengths**: Boss Loot FX picks a line animation by the length of the line, even when it has no version for that length. A 60 ft Acid Breath line then played nothing and showed an "Invalid Asset" error in the console. The closest length that exists now plays, stretched to the line. This is a workaround until Boss Loot FX fixes it, and stops doing anything once it does.

## [14.1.0] - 2026-11-17
### Added
- **Choose which module has priority**: New setting *Priority*. Keep Boss Loot FX first (the default, as before), or let Automated Animations go first: then Boss Loot FX is skipped wherever Automated Animations plays an animation, including effect and condition animations. Automated Animations' own switches and its *play on damage* setting are respected.

### Fixed
- **Witch Bolt played both animations**: Boss Loot FX animates Witch Bolt through its lingering lightning effect rather than on the attack roll, so Automated Animations' Witch Bolt animation played as well. With *Same activity*, an effect now counts as part of the activity that applies it, in both directions. This also affects other spells whose effect one module animates while the other animates the cast.

### Changed
- **Settings**: *Skip Automated Animations when BLFX animates* is now called *Prevent double animations*, and *What counts as a duplicate* applies to both directions.

## [14.0.0] - 2026-11-17
### Added
- **No more double animations**: When Boss Loot FX is going to animate an item, effect or condition, Automated Animations doesn't play its own animation for it. Everything Boss Loot FX doesn't animate still gets its Automated Animations animation.
- **Covers all of Boss Loot FX**: Animations made in the BLFX Animation Editor, BLFX automatic animations (including your Custom Auto-Rec list), effect animations and condition animations. Boss Loot FX's own on/off switches are respected.
- **What counts as a duplicate**: Choose whether Automated Animations is skipped for the whole activity when Boss Loot FX animates it, or only at the exact same moment (for example only on the attack roll).
- **Debug logging**: See in the browser console which animations were skipped and which were allowed.
