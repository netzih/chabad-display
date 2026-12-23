# Chabad Display — Roku channel

A native SceneGraph channel that draws the same screen as the web display. Roku can't
show web pages, so this channel reads the server's JSON feed (`/api/feed.json`) and
lays everything out itself: the clock, both dates, the Shabbat / Yom Tov card (with
service times), notices, today's zmanim, the "Today's Study" card (Chitas, Rambam,
Sefer HaMitzvos), and the rotating panel (events, Hayom Yom, the Chassidic calendar,
holidays, announcements). Hayom Yom, announcements and quotes use the full width.

## 1. Turn on developer mode on the Roku

1. With the Roku remote press **Home ×3, Up ×2, Right, Left, Right, Left, Right**.
2. Write down the IP address shown, accept the license, and pick a password for the
   `rokudev` user. The Roku reboots.
3. Open `http://<roku-ip>` in a browser to check the Development Application Installer page loads.

## 2. Connect it to a display

The channel works with any organization's display server. The first time it opens, it asks for
the display's address (for example `tv.yourorg.org`), checks that it really is a display, and
remembers it. Press the **\*** button on the remote any time to change it.

To skip that question for one organization, pre-fill the address at build time:

```sh
DISPLAY_URL=https://tv.example.org/ ./build.sh
```

## 3. Add the portrait (optional)

Put a JPEG at `images/rebbe.jpg` (portrait orientation, about 540×690 or larger). It is
bundled into the channel. If it's missing, the channel uses the feed's `portrait.image`
from the server (e.g. `https://tv.example.org/img/rebbe.jpg`), and if that fails too it
shows a placeholder frame. `images/rebbe.jpg` is git-ignored.

## 4. Build and sideload

```sh
./build.sh                                     # → ../../dist/roku-community-display.zip
ROKU_IP=10.0.0.50 ROKU_PASS='your-password' ./build.sh   # build + install
```

You can also upload `dist/roku-community-display.zip` by hand on the `http://<roku-ip>` page.

## Good to know

- **A sideloaded channel stays installed** (also across reboots) until you sideload a
  different one; a Roku holds only one dev channel at a time. It shows up on the home screen
  as "Community Display" (dev).
- **Installing it for good, or on several Rokus:** create a channel in the Roku developer
  dashboard (developer.roku.com), upload the zip as a **beta channel** (up to 90 days, by
  invite link) or a **non-certified / private channel**, and add it from the link on each Roku.
- **Screensaver:** Roku starts its screensaver after the idle time in *Settings → Theme →
  Screensaver → Change wait time* when no video is playing. For a full-time display, set that to
  **Disabled**. Use the Roku as a normal TV again with the Home button.
- **Hebrew direction:** if Hebrew appears backwards on your Roku, set `hebrew_reverse=1` in
  the manifest and rebuild.
- The feed refreshes every 2 minutes. The last good copy is saved on the Roku, so the screen
  still works if the server is briefly unreachable. A small red dot in the bottom right means the
  feed is more than 15 minutes old.
- The clock uses the display location's time zone from the feed, not the Roku's setting.

## Files

| Path | What it is |
| --- | --- |
| `manifest` | Channel metadata, optional `display_url`, `hebrew_reverse` |
| `source/main.brs` | Entry point |
| `components/MainScene.xml/.brs` | Layout and rendering (mirrors `web/app.js`) |
| `components/FeedTask.*` | Background download and registry cache |
| `components/Util.brs` | Helpers |
| `images/` | Background, frames, 9-patch panels, channel art (from `tools/make_art.py`) |
| `fonts/` | Figtree, Cormorant Garamond, Frank Ruhl Libre (SIL OFL 1.1, licenses alongside) |

To regenerate the artwork: `python3 tools/make_art.py` (needs Pillow and numpy).
To lint: `npx brighterscript --project bsconfig.json`.
