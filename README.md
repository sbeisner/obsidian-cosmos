# Constellation Cosmos

An Obsidian plugin that shows your vault as a galaxy: a black hole at the centre, each top-level folder a constellation, each note a star. It is a fantasy-themed fork of **Cosmos Map** by Matthew Komiske.

## What's different from Cosmos Map

- **A vortex** replaces the black hole at the centre: a turning purple-and-green swirl. Clicking it still opens the note set in "Note inside the black hole".
- **Zodiac constellations**: you can map each top-level folder to one of the 12 zodiac figures. It is drawn upright and facing the camera, and when you open it, note names appear beside their stars.
- **Full 3D rotation**: drag in any direction, including under and over the galaxy, or use the arrow keys. With "Rotate in 3D" turned on, the idle rotation also tilts through every angle.
- **Folder colours** stay on when the vault has more than 60 notes.
- **Night-sky styling**: indigo sky with gold-thread links and rings. The Cinzel and EB Garamond fonts are bundled.

## Requirements

- Obsidian 1.4.0 or later (desktop or mobile).
- No build step. The plugin ships as plain `main.js`, `manifest.json` and `styles.css`.

## Installation

### Option 1: clone into your vault

```bash
cd "<your-vault>/.obsidian/plugins"
git clone https://github.com/sbeisner/obsidian-cosmos.git constellation-cosmos
```

The folder must be named `constellation-cosmos`, matching the `id` in `manifest.json`.

### Option 2: copy the files

1. Download the repo as a ZIP from GitHub (Code → Download ZIP) and unzip it.
2. Create `<your-vault>/.obsidian/plugins/constellation-cosmos/`.
3. Copy `main.js`, `manifest.json` and `styles.css` into it. Copy the licence and notice files too if you redistribute it.

### Turn it on

1. Restart Obsidian, or reload it from the command palette with **Reload app without saving**.
2. Open **Settings → Community plugins** and turn off **Restricted mode** if it is on.
3. Enable **Constellation Cosmos** in the installed plugins list.
4. If the original **Cosmos Map** plugin is installed, disable it. Running both at once can conflict.

The galaxy opens on startup by default. You can also open it from the command palette with **Constellation Cosmos: Open galaxy map**.

### Updating

If you cloned the repo:

```bash
cd "<your-vault>/.obsidian/plugins/constellation-cosmos"
git pull
```

Then reload Obsidian. Your settings are kept in `data.json` in the same folder. Git ignores that file, so pulling never overwrites it.

## Settings

| Setting | What it does |
| --- | --- |
| Your name | Used in the greeting on the galaxy home screen. |
| Open the galaxy on startup | Opens the galaxy view when Obsidian starts. |
| Rotate slowly on its own | Idle rotation when you are not dragging. |
| Rotate in 3D | Makes the idle rotation also tilt over the top and underneath. |
| Note inside the black hole | Path from the vault root of the note that opens when you click the vortex, for example `Home.md`. That note is left off the map as a star. Empty by default. |

## Controls

- **Drag** to rotate the galaxy in any direction.
- **Arrow keys** rotate it too.
- **Click a constellation** to fly into it, and **click a star** to open its note.
- **Click the vortex** from the home view to fly in and open the black-hole note.

## Mapping folders to zodiac signs and colours

Out of the box, no folders are mapped, so every folder uses Cosmos Map's original layout and colours. To turn folders into zodiac figures, edit these two constants near the top of `main.js`:

```js
const GROUP_ZODIAC = { 'Projects': 'Leo', 'Journal': 'Vir', 'Reading': 'Sco' };
const GROUP_TINT   = { 'Projects': 0,     'Journal': 1,     'Reading': 2 };
```

- Keys are top-level folder names, exactly as they appear in your vault.
- Zodiac codes: `Ari` Aries, `Tau` Taurus, `Gem` Gemini, `Cnc` Cancer, `Leo` Leo, `Vir` Virgo, `Lib` Libra, `Sco` Scorpio, `Sgr` Sagittarius, `Cap` Capricorn, `Aqr` Aquarius, `Psc` Pisces.
- Tints are indexes from 0 to 11 into the plugin's colour palette.

Reload Obsidian after editing.

## Troubleshooting

- **The plugin doesn't appear in the list.** Check that the folder is named `constellation-cosmos` and contains `manifest.json` directly, not inside a nested folder.
- **Blank view or errors on load.** Disable Cosmos Map and reload Obsidian.
- **Constellations show as plain clusters.** Folder names must match the `GROUP_ZODIAC` keys exactly, including capitalisation.
- **Clicking the vortex does nothing.** Check that "Note inside the black hole" points to a note that exists, using a path from the vault root.

## Licence

MIT. See [`LICENSE`](LICENSE). The original Cosmos Map code is by Matthew Komiske and is released under MIT with his permission. The changes in this fork are by Steven Eisner, also under MIT. The bundled constellation data and fonts keep their own licences, listed below.

## Credits

- Cosmos Map: Matthew Komiske (MIT).
- Constellation figures: [d3-celestial](https://github.com/ofrohn/d3-celestial) by Olaf Frohn (BSD 3-Clause). See `NOTICE-d3-celestial.txt`.
- Fonts: Cinzel and EB Garamond (SIL Open Font License 1.1). See `FONTS-LICENSE.txt`.
