# LG Seller Lounge: Community Display submission notes

## App info
- App ID: `org.communitydisplay.tv`
- Service platform: **webOS** only (not NetCast)
- Use appinfo.json data: **Yes**, upload `platforms/webos/appinfo.json`
- Deep Link URL and DIAL: leave empty
- Chipset: **All**, then Add File: `dist/webos/org.communitydisplay.tv_1.1.0_all.ipk`

## Images (all in `platforms/webos/store/` unless noted)
- App Icon: `icon-400.png` (400×400, flat background, no gradient)
- App Tile Color: `#12264A` (must equal the icon background; replace `#071226` if it was pre-filled)
- Screenshots, in this order (1920×1080):
  1. `screenshot-1.png`: main screen with clock, Shabbat times, zmanim, study and events
  2. `screenshot-2.png`: event spotlight with flyer and QR code
  3. `screenshot-3.png`: Chassidic calendar
  4. `screenshot-4.png`: upcoming holidays
  - Before uploading: all of them show the Rebbe's portrait. Confirm the photo license allows public store use; otherwise retake them with the portrait hidden.
- Splash Screen Background: `platforms/webos/splash.png` (1920×1080)

## For LG's testers (UX scenario / test notes)
- On first launch the app asks for the display's address. Type `tv.jewish-richmond.com` and press OK.
- Hold OK for 2 seconds, or press the red button, to change the address.
- Back on the main screen exits to the TV's Home screen.

## Still to prepare
- Description (short and long), category, age rating
- Sales info: free; countries
- Self-checklist filled in with real test results
- UX scenario document
