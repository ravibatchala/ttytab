# ttytab

ttytab is a keyboard-first Firefox extension for the new tab page. It keeps tabs, parked sessions, quick links and read-later pages local.

> **Work in progress — not a final release.** UI and behaviour may still change.

## Features

- **Continue** — recent closed windows and cleaned-up tabs, with URL filtering and undo.
- **Page actions** — press `Space`, then `c` clean up, `p` park or `s` saved.
- **Parking** — preview which tabs will close, park them as a named or unnamed session, or add them to an existing session.
- **Saved library** — sessions, cleaned-up tabs, saved pages, snoozed pages and an archive, with saved-data backup/import.
- **Undo stack** — `u` steps back through the last several cleanups, parks and drops while their toast is fresh.
- **Quick links** — editable link tiles with a boxed accent hotkey chip and per-link jump/new-tab behaviour.
- **Commands** — `/help`, `/tabs`, `/hist`, `/bm`, `/audio`, `/copy`, `/park`, `/save`, `/link`, `/read`, `/cleanup`, `/dupe` and more; recently used commands float to the top, and `↑` on an empty prompt recalls the last query. The `tt` address-bar keyword works too.
- **Toolbar and shortcuts** — click the toolbar button to open ttytab; `Alt+Shift+T` opens a new ttytab page and `Alt+Shift+S` opens it with the saved library (rebindable in Firefox's extension shortcut settings).
- **Local-only** — no accounts, analytics, telemetry or host permissions. Page data uses `browser.storage.local`; private windows stay isolated.

## Keyboard

| Keys | Action |
| --- | --- |
| `Space` then `c` / `p` / `s` | Clean up / park / saved |
| `u` | Undo the last destructive action; press again to step back |
| `1` `2` `3` | Restore Continue slot 1, 2 or 3 |
| `/` | Search tabs, bookmarks, history and commands |
| `,` | Config |
| `?` | Full keymap |
| `a`–`z` (except `u`), `0`, `4`–`9` | Quick links |
| `Shift` + link key | Open a fresh page instead of jumping |
| `Alt` + link key | Open in a background tab |

## Development

Requirements: Firefox desktop, Node.js and `npx`.

```sh
npm install
npm run test       # node --test
npm run lint       # web-ext lint
npm run build      # web-ext-artifacts/ttytab-3.0.0.zip
npm run start      # web-ext run
```

The package is built from runtime files only (manifest, background script, `ttytab/` page, `src/`, fonts and icons). Docs, tests and probe tooling are not packaged.

## Tests

Tests live in `test/` and use Node's built-in test runner with a small browser mock:

- `test/backup.test.js`
- `test/calc.test.js`
- `test/config.test.js`
- `test/continue-filter.test.js`
- `test/focus.test.js`
- `test/fuzzy.test.js`
- `test/links.test.js`
- `test/omnibox.test.js`
- `test/palette.test.js`
- `test/ranking.test.js`
- `test/readlater.test.js`
- `test/recents.test.js`
- `test/sessions.test.js`
- `test/tabdebt.test.js`
- `test/themes.test.js`
- `test/undo.test.js`

Real-Firefox verification scripts live in `tools/firefox-probes/`; they are optional dev tooling and require Selenium/geckodriver. Reference screenshots are in `docs/`.
