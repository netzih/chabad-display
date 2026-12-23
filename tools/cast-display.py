#!/usr/bin/env python3
"""Put the display on a TV with Chromecast built-in (Vizio SmartCast/VIZIO OS, Google TV, Chromecast, many Sony/TCL/Hisense sets).

    pip install pychromecast
    tools/cast-display.py --list
    tools/cast-display.py "Living Room TV" https://tv.example.org/
    tools/cast-display.py "Living Room TV" https://tv.example.org/ --app-id ABCD1234   # your own registered receiver
    tools/cast-display.py "Living Room TV" --stop

Without --app-id it uses DashCast, a public Cast receiver that shows any web page, so nothing has to be
registered with Google. With your own receiver app id, register https://<host>/?cast=1 as the receiver URL
in the Google Cast SDK Developer Console; the page then turns off the Cast idle timeout itself.
Run it from cron or Home Assistant (shell_command) to bring the display back after the TV is turned on.
"""
import argparse
import sys
import time

import pychromecast
from pychromecast.controllers.dashcast import DashCastController


def find(name):
    casts, browser = pychromecast.get_listed_chromecasts(friendly_names=[name] if name else None)
    return casts, browser


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('device', nargs='?', help='Cast device name as shown in the Google Home app')
    ap.add_argument('url', nargs='?', help='Display page URL')
    ap.add_argument('--app-id', help='Your registered Cast receiver app id (optional)')
    ap.add_argument('--list', action='store_true', help='List Cast devices on the network')
    ap.add_argument('--stop', action='store_true', help='Quit whatever is casting on the device')
    ap.add_argument('--if-idle', action='store_true', help='Only cast when nothing else is playing (for cron)')
    a = ap.parse_args()

    if a.list:
        casts, browser = find(None)
        for c in casts:
            print(f'{c.cast_info.friendly_name}\t{c.cast_info.model_name}\t{c.cast_info.host}')
        browser.stop_discovery()
        return

    if not a.device:
        ap.error('device is required')
    casts, browser = find(a.device)
    if not casts:
        browser.stop_discovery()
        sys.exit(f'No Cast device named "{a.device}" found. Try --list.')
    cast = casts[0]
    cast.wait(timeout=15)

    if a.stop:
        cast.quit_app()
        browser.stop_discovery()
        return
    if not a.url:
        ap.error('url is required')

    if a.if_idle:
        app = cast.app_id
        busy = app and app not in (pychromecast.config.APP_BACKDROP, a.app_id, 'CC1AD845', '84912283')
        if busy and cast.status and not cast.status.is_stand_by:
            print(f'Busy with {cast.app_display_name}; leaving it alone.')
            browser.stop_discovery()
            return

    if a.app_id:
        url = a.url + ('&' if '?' in a.url else '?') + 'cast=1'
        cast.start_app(a.app_id)
        print(f'Launched receiver {a.app_id} (receiver URL is set in the Cast console; {url})')
    else:
        dc = DashCastController()
        cast.register_handler(dc)
        dc.load_url(a.url, force=True)
        print(f'Casting {a.url} to {cast.cast_info.friendly_name} via DashCast')
    time.sleep(3)
    browser.stop_discovery()


if __name__ == '__main__':
    main()
