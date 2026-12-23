# Chabad Display

A TV screen for the shul or home: clock, Hebrew date, Shabbat and Yom Tov times, today's zmanim, Chitas and Rambam, Chassidic dates, upcoming holidays, and events from CiviCRM. It also has a portrait of the Rebbe.

It is a web page plus thin TV apps. The TV stays a normal smart TV: the display is just an app or a cast you open, and Back or Home leaves it.

```
                       ┌───────────────────────────────┐
 CiviCRM iCal feed ──▶ │ server/ (Node, Hebcal)        │ ──▶ /api/feed.json ──▶ Roku channel (native)
                       │  serves web/ + the JSON feed  │ ──▶ /  (web page)  ──▶ browser, Cast, webOS, Tizen, Android/Fire TV
                       └───────────────────────────────┘
```

## Pieces

| Folder | What it is |
|---|---|
| `server/` | Node 22 service with no framework. It computes everything with `@hebcal/core` and `@hebcal/learning` and caches CiviCRM events for 10 minutes. |
| `web/` | The display: one 1920×1080 page scaled to any screen. It is plain ES5 so older TV browsers run it. |
| `platforms/android` | One APK for **Android TV, Google TV and Fire TV**: a full-screen WebView that keeps the screen awake. |
| `platforms/webos` + `platforms/shell` | **LG webOS** app (.ipk) |
| `platforms/tizen` + `platforms/shell` | **Samsung Tizen** app (.wgt) |
| `platforms/roku` | **Roku** channel in SceneGraph/BrightScript. Roku has no web engine, so it renders the JSON feed natively. |
| `tools/cast-display.py` | Casts the page to **Vizio** (SmartCast / VIZIO OS) or any TV with Chromecast built-in |
| `tools/build-tv-apps.sh` | Builds every TV app into `dist/` (generic, or pre-filled with one display URL) |

## Configuration

Copy `server/config.example.json` to `server/config.json` and edit it. These are the keys:

- `location`: latitude, longitude and timezone. The default is Richmond, CA.
- `times`: candle lighting is 18 minutes before sunset. Havdalah and nightfall are at 8.5°, matching the weekly email. `locale: "ashkenazi"` gives "Parshas", "Shabbos Shirah" and "Teves". Set `shabbatWord` to "Shabbos" if you prefer that spelling.
- `portrait`: the image path and caption. Put the photo at **`web/img/rebbe.jpg`**. A portrait-orientation image of at least 1100×1400 works best; it's cropped to an arch, so center the face in the upper third. The photo is git-ignored, so a licensed photo isn't published by accident. Until you add one, the frame shows a placeholder.
- `events.icalUrl`: CiviCRM's public event feed, `…/civicrm/event/ical?reset=1&list=1`. Only events marked public show up.
- `slides`: the order and seconds per slide for the rotating panel: `events`, `learning`, `chabad`, `holidays`, `announcements` and `quotes`.
- `announcements`: a list of `{ "title": "…", "body": "…" }`. Each one becomes its own slide.
- `quotes`: a list of `{ "text": "…", "source": "…" }`. One is shown per day; add `quotes` to `slides.order` to turn it on.
- `services`: recurring services, for example `{ "title": "Shabbat Services", "weekday": 6, "time": "10:00", "durationMinutes": 150, "location": "…" }`. `weekday` runs from 0 (Sunday) to 6 (Shabbat). The next occurrence shows on the Shabbat card and in Upcoming Events.
- `hayomYom.file`: defaults to `data/hayomyom.json`. It holds one entry per Hebrew date, such as `{ "Kislev 15": { "text": "…", "source": "…" } }`; see `data/hayomyom.example.json`. The English text in that file belongs to Kehot and Chabad.org and is included here with permission; get their permission before reusing it elsewhere. The slide is skipped on days with no entry.

The server rereads the config on every request, so no restart is needed.

## Admin site

Go to `https://<host>/admin`. Sign in with `ADMIN_PASSWORD` from `.env` next to `compose.yaml`; change it there, then run `docker compose up -d`. From the admin site you can:

- Show or hide each upcoming event, turn its flyer spotlight on or off, upload a different flyer, and edit the spotlight description.
- Turn slides on or off, reorder them, and set how many seconds each one stays up.
- Add announcements, optionally with an image and a start or end date.
- Edit the weekly services.
- Change the portrait and its captions.

Changes are saved in `data/settings.json`, which overrides `server/config.json`, and uploads go in `data/uploads/`. The TVs pick up changes within about 2 minutes.

## Run locally

```sh
cd server && npm install && PORT=8099 npm start
open http://localhost:8099/
```

Preview any moment with `?at=`, for example `http://localhost:8099/?at=2026-12-05T10:00:00-08:00&slide=1`. `slide` picks the starting panel. `GET /api/feed.json?at=…` shows the data.

## Deploy

```sh
docker compose up -d --build        # listens on 127.0.0.1:8099
```

Put it behind Caddy with a public HTTPS hostname. Cast and the packaged apps need HTTPS for anything outside the LAN.

```
tv.example.org {
    reverse_proxy 127.0.0.1:8099
}
```

## Putting it on each TV

The TV apps aren't tied to one organization. Every organization runs its own server (its own
location, events and admin site), and the same apps work with all of them: the first time an app
opens it asks for the display's address, such as `tv.yourorg.org`. It checks that address
against the server's `/api/info` before saving it, so a typo or a random website is caught right
away. To change it later, hold **OK** for 2 seconds (Menu also works on Android, the red button on LG
and Samsung, and the **\*** button on Roku).

```sh
tools/build-tv-apps.sh                              # generic apps → dist/
tools/build-tv-apps.sh https://tv.example.org/      # pre-filled for one organization (still changeable)
```

### Vizio (VQD65M-0804, VIZIO OS / SmartCast)
Vizio doesn't allow side-loaded apps, but its TVs have **Chromecast built-in**, so you cast the page. Once casting, the TV keeps showing it until someone changes input or opens an app.

- **Quickest, no setup:** `pip install pychromecast`, then `tools/cast-display.py "<TV name>" https://tv.example.org/`. Use `--list` to see the names. This uses DashCast, a public receiver that shows any web page.
- **Your own receiver (recommended long-term):**
  1. Register a Custom Receiver in the [Google Cast SDK Developer Console](https://cast.google.com/publish) ($5 one-time).
  2. Set its URL to `https://tv.example.org/?cast=1`.
  3. Add the TV's serial number as a test device, or publish the app.
  4. Run `tools/cast-display.py "<TV name>" https://tv.example.org/ --app-id <ID>`. In this mode the page turns off Cast's idle timeout itself.
- **Automate it:** run the script from cron or a Home Assistant `shell_command` when the TV turns on. Add `--if-idle` so it doesn't interrupt someone watching something.
- Without casting, a $25 Fire TV Stick or Google TV Streamer on an HDMI port runs the Android app below.

### Android TV / Google TV / Fire TV
1. Install `dist/community-display-android.apk`:
   - **Fire TV:** Settings → My Fire TV → Developer options → Install unknown apps, then use the Downloader app or `adb install`.
   - **Google TV:** turn on Developer options, then use `adb connect <ip>` and `adb install`.
2. Open **Community Display** from the apps row and type the display's address.
3. Remote controls:
   - **Menu**, or holding **OK** for 2 seconds, changes the display address.
   - **Back** exits.

### LG webOS
1. Install the *Developer Mode* app from the LG Content Store and sign in with an LG developer account.
2. Turn on Dev Mode and Key Server.
3. Run `npx -p @webos-tools/cli ares-setup-device` to add the TV.
4. Run `npx -p @webos-tools/cli ares-install -d <tv> dist/webos/*.ipk`.

Dev Mode apps expire after 50 hours unless the session is extended, either from the Developer Mode app or with `ares-extend-dev`. Publishing to the LG Content Store removes that limit.

LG has no official way to block the screensaver for a non-video app. The shell uses the undocumented `tvpower` screensaver-request call (the same service Kodi uses), but **test it on your set.** If the screensaver still appears, newer webOS versions don't allow blocking it.

### Samsung Tizen
1. Install Tizen Studio with the TV Extension and create a Samsung certificate profile.
2. Run `tools/build-tv-apps.sh`; it packages a .wgt when the `tizen` CLI is on your PATH.
3. Turn on Developer Mode on the TV: Apps → press 1 2 3 4 5 → enter your Mac's IP.
4. Install: `sdb connect <tv-ip>`, then `tizen install -n dist/tizen/*.wgt -t <device>`.

### Roku
See `platforms/roku/README.md`. In short, enable Developer Mode with Home×3, Up×2, Right, Left, Right, Left, Right, then sideload the zip that `platforms/roku/build.sh` makes.

## What's computed

- **Zmanim:** Alos 16.1°, sunrise, latest Shema and Shacharis (GR"A / Alter Rebbe, sunrise to sunset), chatzos, mincha gedolah, sunset, and nightfall. Past times are dimmed and the next one is highlighted.
- **Shabbat / Yom Tov card:** the next candle lighting and the end time, with a countdown. It shows a greeting while Shabbat or Yom Tov is in progress and handles 2–3-day Yom Tov.
- **Notices:** the night's Chanukah candle count ("before Shabbat candles", "after Havdalah"), fast start and end times, and the Omer count.
- **Hebrew date:** it advances at sunset and is labelled "from sunset".
- **Daily study:** Chumash (the week's parsha, today's aliyah), Tehillim (monthly cycle), Tanya, Rambam (3 chapters and 1 chapter), and Sefer HaMitzvos. These are always on screen in the "Today's Study" card.
- **Hayom Yom:** shown from your licensed file, at full width, with the font sized to fit and long entries split across pages.
- **Chassidic calendar:** 21 Chabad dates, including Yud-Tes Kislev, Yud Shvat, Yud-Alef Nissan and Gimmel Tammuz.
- **Holidays:** Yom Tov, fasts, Rosh Chodesh, special Shabbatot and Chanukah.
- **Events:** the next CiviCRM public events, paginated if they don't fit.

The page refreshes the feed every 2 minutes and keeps the last good copy if the network drops. A red dot in the footer means the data is stale. It reloads itself daily at 3:30 AM to pick up code changes, and shifts a few pixels every 10 minutes to protect against burn-in.

## When the server or internet is down

The screen keeps going on what it last received, and keeps changing on time:

- Every 30 minutes each TV also downloads `/api/ahead.json`: the next 14 days of the screen at every moment
  it changes (midnight, sunset, nightfall, candle lighting, Havdalah). That covers the Hebrew date,
  zmanim, the Shabbat card, Today's Study, Hayom Yom, holidays, Chassidic dates, announcements and the
  events list with its "Tomorrow / In 3 days" labels. It's about 100 KB, or about 14 KB compressed.
- While the server is unreachable, the page moves through those steps by the TV's clock. Admin changes
  made during an outage show up once the server is back. A small red dot in the corner means the data is
  more than 15 minutes old.
- The Rebbe's photo is saved on the TV too. Event flyers that aren't in the TV's cache are left out of
  the spotlight; the title, time and QR code still show.
- **Turning the TV off and on during an outage:** the LG, Samsung and Android/Fire TV apps carry their
  own copy of the display page, so they open it with the saved data and check every minute for the server.
  When it's back they switch to it. The Roku channel draws everything itself and keeps its saved copies
  in `cachefs:`.
- The nightly 3:30 AM reload only happens if the server answers.
- A plain web browser can't open the page while the server is down. That's one more reason to use the apps.
