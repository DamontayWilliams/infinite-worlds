# Music

Put your music files here. Each world plays the file named in its code, if it exists:

| World | File it looks for |
|---|---|
| New York street | `new-york.mp3` |
| Café Lumen | `cafe-lumen.mp3` |
| Coffee World | `coffee-world.mp3` |

How it works:

- Tracks loop, and crossfade when you travel between worlds.
- If a file isn't here, that world is just quiet apart from its ambient sounds. Nothing breaks.
- MP3 and OGG both work. Keep files small (about 128 kbps), because the Quest downloads them over Wi-Fi.
- The volume is set by the "Music" slider in the settings menu (⚙).

To use a different file name, change the `this.music = '…'` line in that world's file under `src/worlds/`.

**Licensing:** only use music you made yourself, or music whose licence allows use on a public website (for example CC0 or CC-BY, with credit given in ASSETS.md).
