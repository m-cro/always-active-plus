# Always Active Plus

This extension protects against web pages tracking the activity state of the page. Some websites use this track to only offer services when the tab is active. By installing this extension a small script is injected into every webpage which overwrites the "document.visibilityState", and "document.hidden" properties to pretend the tab is always in the active state (document.visibilityState = 'visible' and document.hidden = false).

It also suppresses DOM event paths that can expose a transition to another app: focus/blur and focus-boundary events, visibility changes, page hiding, pointer capture loss, and mouse/pointer boundary events caused by moving onto an external overlay. Configure keyboard events to block from the options page using a `KeyboardEvent.key`, `KeyboardEvent.code`, numeric `keyCode`, or modifier name. Modifier names match events while held, and `Alt+Shift` matches that combination. The default blocked key values are `AltLeft`, `MetaLeft`, `Meta+Shift`, `Shift@Alt`, `Shift@Alt+Shift`, `Shift@none`, and `Shift@Meta`. A hostname policy can opt out with `"keyboard"`, `"mouseleave"`, or `"mouseout"`.

Fullscreen protection is optional and off by default (**Keep the fullscreen state when the page is hidden**, experimental). Browsers force-exit fullscreen when its tab is hidden; with this enabled the page keeps seeing its last fullscreen state, and the resulting `fullscreenchange`/`fullscreenerror` events are blocked, only while the tab is hidden. A hostname policy can opt out with `"fullscreen"`.

The toolbar button reports its state without relying on color or the popup: its badge reads `ON` or `OFF` for the current tab (turn it off with **Show the ON/OFF badge text on the extension button**), and its accessible title names the site and whether it is kept active.

Use **Test Rules** in the options page to open the built-in protection test page. Its active/paused controls affect that page only. The Keyboard Event Lab is built into the options page under **Blocked Keyboard Events**. Capture keydown, keypress, and keyup events there, then select rows and choose whether to block keys, modifier states, combinations, or exact event signatures.

Settings save automatically by default. Turn off **Automatically save settings** to apply edits with **Save Options**. The lab’s **Block key + modifier state** action adds entries directly to **Blocked key values**, such as `Shift@Alt+Shift` or `a@none` for a key with no active modifiers.

The options page has mouse re-entry controls. Smoothing runs only while both `mouseleave` and `mouseout` blocking are on, which is the default. Humanize ranges from 0–1 and adds a bounded randomized curve and slight timing variation. Interpolation at 0 leaves mouse movement immediate; higher values make generated mouse and pointer move events follow a smooth curve through buffered positions more slowly after the browser loses focus. Interpolation ranges from 0–1, while start and stop smoothness range from 0–2. When another app covers the browser without sending an exit event, a pause in mouse input followed by a distant move starts the same smoothing from the last position seen by the page. Start and stop smoothness control acceleration and braking. The defaults are 0.5 humanize, 0.35 interpolation, 0.3 start smoothness, and 0.3 stop smoothness. A second return joins the unfinished path in order. A mouse click ends interpolation and moves the generated cursor position to the click. Native movement resumes when the generated cursor catches up.

By default, the extension is enabled on all sites. The options page can switch to
an opt-in hostname list; in all-sites mode, the hostname list is a set of
exceptions.

## YouTube Preview
[![YouTube Preview](https://img.youtube.com/vi/7gr44trZr_o/0.jpg)](https://www.youtube.com/watch?v=7gr44trZr_o)

## Development

```sh
node --test test/*.test.js
node scripts/test-browser-interpolation.mjs
node scripts/test-browser-keyboard-lab.mjs
node scripts/test-browser-overlay-reentry.mjs
npx --yes web-ext@10.8.0 lint --source-dir v3
npx --yes web-ext@10.8.0 build --source-dir v3
```

The browser interpolation test drives real Chrome mouse input through the injected script. Set `TEST_UNPACKED=1` to load and test the unpacked extension through Chrome DevTools, including its content script registration. Add `TEST_SITE=1` to test the DPIonMouse movement canvas directly; this requires network access. Add `TEST_CANVAS_ONLY=1` to verify that leaving just the canvas does not interpolate, `TEST_OVERLAY=1` to verify that a DOM overlay does not interpolate, `TEST_OS_OVERLAY=1` to test an in-canvas return after a quiet overlay gap, `TEST_SECOND_ENTRY=1` to test two focus returns in order. Set `TEST_SETTINGS=1` to measure each slider's effect in Chrome. Set `CHROME_BIN` to a Chromium-based browser binary if Chrome is installed elsewhere.

To create a Chrome-compatible MV3 build and ZIP package:

```sh
node scripts/build-chrome.mjs
```

The unpacked extension is written to `dist/chrome`; load that directory through
Chrome's **Extensions** page with Developer mode enabled. The corresponding ZIP
is written to `dist/packages` for Chrome Web Store upload.

Tagged versions are validated, submitted to Firefox Add-ons, and attached to a
GitHub Release automatically. See [Firefox release setup](docs/FIREFOX_SUBMISSION.md).

## Links

- [Source code](https://github.com/m-cro/always-active-plus)
- [Issue tracker](https://github.com/m-cro/always-active-plus/issues)
- [Privacy statement](PRIVACY.md)

## License

Always Active Plus is released under [MPL-2.0](LICENSE).
