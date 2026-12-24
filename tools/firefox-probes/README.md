# Firefox probes

These are the Selenium/geckodriver probes used to verify real browser
behaviour (toolbar focus, private-window isolation, omnibox, toasts, search
flow, theme/UI layout and the release-polish checks). They are dev tools only:
none of this directory is packaged in the AMO zip.

## Setup

Run everything from the repository root.

```sh
npm install                         # installs selenium-webdriver (devDependency)
npx --yes web-ext@latest build      # creates web-ext-artifacts/ttytab-3.0.0.zip
npm run fixture                     # local fixture pages on http://127.0.0.1:8791
geckodriver --port 4445 &           # geckodriver must be on PATH / installed separately
```

The scripts assume macOS Firefox at `/Applications/Firefox.app/Contents/MacOS/firefox`
and a geckodriver WebDriver endpoint at `http://127.0.0.1:4445`. Edit
`options.setBinary()` / `.usingServer()` in a probe if your setup differs.
Each probe launches a fresh temporary Firefox profile, installs the zip as a
temporary add-on, and prints a JSON line (`probeNN {...}`) to stdout.

## What each probe covers

| Probe | Coverage |
| --- | --- |
| `probe60.mjs`, `probe61.mjs`, `probe62.mjs` | Final v3 layout: 900px centre column, prompt/Continue geometry, palette overlay, wide/compact scales, themes, URL BAR and empty/first-run Continue copy. |
| `probe63.mjs`, `probe64.mjs` | UX polish: URL BAR dimming (links 0.32, hints 0.25, brand dot 0.35), tile dimensions/overflow, slash Tab completion, palette inert/dimmed background, short-viewport scrolling, read-later `keepAfterOpening` default and false behaviour. |
| `probe65.mjs`, `probe66.mjs`, `probe67.mjs` | Private-window isolation with `Run in Private Windows`: quick-link dots/jumps, recents, palette search, Continue closed sessions, read-later `priv:` keys, omnibox suggestions and `storage.local` separation. |
| `probe68.mjs` | `/park <name>` shows the parked session name instead of the tabs it just closed (own-close snapshot suppression). |
| `probe69.mjs` | `/dupe` no longer leaves the closed duplicate as a Continue row, immediately or after reload (`ownClosed` markers). |
| `probe70.mjs` | `/read <url>` keeps query strings; `Shift+Enter` on an unmatched web row opens a new foreground search tab and closes the old new-tab page. |
| `probe71.mjs`, `probe72.mjs` | New tabs created as inactive `about:blank` receive `browser.search.search({ query, tabId })` without the new-tab override racing navigation. |
| `probe73.mjs` | Continue source tags (`parked`, `swept`, `closed`), named-session inline rename (Enter/Esc), `Alt`+hotkey and `Alt`+click background quick links, `?` overlay hint, and the one-time `keepAfterOpening` default migration (`true` once, later explicit `false` respected). |
| `probe74.mjs` | Saved dock and counts: footer `saved (N)` matches visible rows (sessions + saved pages + swept sessions), only named sessions show no due strip and no `read later (0)`, fixed header/due with internal `.drawer-body` scrolling, footer/page stay put on opening at 1600×~1001 and 1400×~799, scroll survives item removal, archive/back reset scroll, due rows add `· D due` and fixed due actions. Run with `npm run probe:saved`. |
| `probe75.mjs` | Reopened parked sessions: `/park work` starts in Continue, first reopen keeps it saved (`lastRestoredAt`) but drops the unpinned row from Continue and drawer reads `parked (reopened)`, reload keeps that state, palette `ses` still finds it; pinning to slot 2 brings it back to Continue and keeps it pinned/reopened across another restore. Run with `npm run probe:parked`. |
| `probe76.mjs` | Continue × dismiss: closed rows hide locally (Firefox recent list untouched), swept/named/pinned/snoozed rows remove from Continue without deleting saved data (pinned unpins; snoozed reminder clears snooze/keeps item), undo restores exact state, markers persist across reload, 62px layout/no nested button/focusable ×. Run with `npm run probe:continue`. |
| `probe77.mjs` | Space leader menu + keymap: welcome one-time card, footer badges, pill labels, menu open/no timeout/repeat/unknown/Esc/second Space/click outside, Space c/p/s/t actions, park picker/filter/Esc, Space typed in prompt, focused-button Space. Run with `npm run probe:keymap`. |
| `probe78.mjs` | Park picker site/tab toggles, preview Enter/Esc, unnamed persistent park + undo, named park, add to existing `/save` session (exact URL dedupe, origin switch, `lastRestoredAt`/marker clear, undo), single-tab restore from drawer, 50-session limit abort, legacy unnamed-park migration. Run with `npm run probe:park`. |
| `probe79.mjs` | Link/key conflict matrix: links on c/p/s/l/t/4/9/k/x/z; plain keys open links, Space chords never do; Alt+letter/digit background; Shift+letter/digit fresh; saved drawer suppresses links and keeps drawer keys. Run with `npm run probe:links`. |
| `probe80.mjs` | Saved library/read later: footer counts, due strip, snoozed group/wake, archive restore, `/read tab`, saved-data backup export/import, welcome dismissal persistence, contextual park tip. Run with `npm run probe:library`. |
| `probe81.mjs` | Footer/header/copy pass: two wrapping footer groups, work-only status counts (no `all clear` or dot separators), hidden footer park while Continue is empty, whole-button hit targets and aria labels, quiet `SHORTCUTS` vs outlined `ADDRESS BAR`, pinned-note visibility, `continue` label and merged empty copy, hostname name for same-name `x` quick link, due suffix; widths 1600→500 (desktop one action row, ≤720 two equal columns) with no overflow/overlap. Run with `npm run probe:footer`; set `PROBE_SHOTS=/path` to save screenshots at 1600/760/680/520. |
| `probe82.mjs` | Today note + quick-link keycaps: footer has no Today/Focus button; the Today note sits in the lower-right whitespace flush with the footer chrome, shows `today` + boxed `t` when empty and only the 21px right-aligned sentence + boxed `t` when filled; clicking or `Space t` opens a right-aligned auto-growing textarea with accent underline, Enter/click-away save to `storage.local` and reload, Esc cancels, long 80-char notes wrap without overlap/overflow, Space menu/overlay call it today; quick-link hotkeys render as boxed `kbd.keycap.ql-key` chips matching footer keys, fit every default name/tile at normal/compact/wide scales and 520px, including hostname fallback; responsive right alignment and balanced two-column narrow footer. Run with `npm run probe:focus`; `PROBE_SHOTS=/path` saves screenshots. |

Note: probes `60`–`76` were written against earlier milestones (before the `space` leader keymap, park preview and cleaned-up/read-later split); keep them as historical references and update their selectors/commands before re-running against the current build.

| `localserver.mjs` | Tiny fixture server at `http://127.0.0.1:8791` used by the probes for local tabs/bookmarks/history; start with `npm run fixture`. |
| `icon-shots.mjs` | Regenerates the six `docs/icon-*.png` dark/light screenshots (2560×1566 chrome-context captures: tab strip, vertical-tabs sidebar, `about:addons` Extensions card). Run with `npm run icons` after a build. |

Probes write report JSON/run logs next to the scripts; those are gitignored.
The unit tests (`node --test`) are the fast source of truth for pure logic;
probes are the slower real-Firefox checks for browser glue.
