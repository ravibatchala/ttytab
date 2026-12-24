# ttytab — store listing

## Summary (132 characters max)

Keyboard-first new tab: park or save tabs, copy links as Markdown, sweep with undo, jump to open tabs. Local, no tracking.

## Full description

ttytab is a keyboard-first new tab page for Firefox. It keeps the controls you need in one calm place: a command bar for tabs, bookmarks, history and named sessions, Continue slots for closed windows and parked tabs, single-key quick links, and a saved library for sessions and read-later items that never deletes anything without a click. Everything runs locally. There are no accounts, no analytics, no remote code, no host permissions and no network requests by default.

opening a new tab puts focus in Firefox’s address bar as usual, so typing works exactly as in stock Firefox; press Esc to switch on the single-key shortcuts. New windows use the same ttytab page too through Firefox’s homepage override (when Homepage and new windows is set to it; Firefox shows its own control for that setting).

What it does:

- **New windows and new tabs.** `chrome_url_overrides.newtab` replaces new tabs, and `chrome_settings_overrides.homepage` points new windows (and the Home button / home startup page) at the same bundled page. Firefox owns and shows the homepage setting; choose Firefox Home, Blank page or Custom URLs in Settings → Home to opt out. No extra permission.
- **Continue.** One rounded list card labelled `continue · recent` with three aligned rows and square `1` `2` `3` keycaps. Each row carries a quiet source label (`closed`, `parked`, `saved`, `swept` or `snoozed`), then its title; muted tab-count and age metadata sits right, pinned sessions carry a small orange dot, and a helper line explains `press 1–3 to reopen · /park <name> closes tabs into a session · u undo`. A small dim `×` at the right of each row removes only that row from Continue with undo (`removed from Continue`); saved sessions, swept tabs and Firefox's own recently-closed list stay intact, and dismissing a pinned row also unpins it. Recently closed windows, swept sessions, parked sessions and pinned named workspaces stay in place; tabs closed by `/park`, sweep, `/dupe` or restore-undo do not duplicate as recently closed rows, extension pages and search-result clutter are filtered out.
- **Command palette.** Press `/` to search open tabs, bookmarks, history and named sessions. The palette floats 10px under the prompt as a solid card with a shadow; Continue and quick links stay exactly where they are and softly dim behind it instead of sliding or being pushed around. Each row has a source tag, orange match highlighting, a warm selected state with a left accent edge, and muted context notes. Press `Tab` on a partial slash command to complete it (`/pa` → `/park `) without running it. Results scroll inside the palette on short windows so header/footer hints stay visible. Live arithmetic gives a `= value` row; a URL or domain gives an `open <url>` row. Recent tabs appear instantly on an empty prompt, preselected so `/` then Enter jumps to where you were.
- **Bangs.** Short search prefixes: `yt cats`, `gh tabs`, `w firefox`, `mdn fetch`, `x firefox`, editable in config or raw JSON and switchable off.
- **Address bar (`tt`).** Type `tt ` in Firefox’s address bar on any page: `tt yt ambient`, `tt gh react`, `tt x firefox`, `tt auth` (finds matching tabs and bookmarks), or `tt park design` (opens ttytab with `/park design` ready to confirm). Suggestions use compact descriptions (`title — hostname`) and short `open:1` tokens rather than full URLs with query strings. The omnibox keyword is fixed to exactly one key, `tt`, at install time; it cannot be renamed in settings and cannot also be `yt`/`gh` ambient (bare bangs remain inside the new-tab palette). Suggestions are plain text rows; commands never run from the address bar until you press Enter in ttytab.
- **Tab rows.** Open-tab rows show idle age and text audio tags (`[snd]`, `[muted]`); Alt+Enter toggles mute, `/audio` lists audible and muted tabs (Enter jumps), and `/mute` lists them to toggle mute with Enter.
- **Named sessions and fixed slots.** Saved and parked sessions live under a `sessions (S)` heading in the saved drawer, with restore, inline `rename` (Enter or blur saves, Esc cancels), `pin` buttons `1` `2` `3`, and remove. They never age or move to the archive. Pinning a session (including a `/save` session) reserves that exact Continue slot, so newer windows fill only the remaining slots; pinning an occupied slot replaces its previous owner. `/park <name>` closes tabs into a session that appears in Continue by recency until it is reopened once (unpinned reopened workspaces leave Continue but stay in the saved drawer and palette search, with the drawer label `parked (reopened)`; pinned ones stay in their slot). `/save <name>` keeps tabs open and stores a named session for palette `ses` search and the drawer (or a pinned slot).
- **Copy, park, save and link.** `/copy` copies the highlighted row as a Markdown link, `/copy all` copies every tab in the window as a Markdown list, `/park [name]` closes unpinned tabs into a session (named park appears in Continue), `/save <name>` keeps tabs open and stores a named session, and `/link` opens the quick-link editor prefilled from the highlighted tab. `/read <url>` preserves query strings in saved URLs; dropping read later items and undoing keeps any new items added meanwhile.
- **Tab debt.** `s` sweeps stale tabs into a reversible session with 10-second undo. `/dupe` closes duplicate copies, keeping one per group. `/discard` unloads stale tabs without closing them. `/group` groups tabs by site when Firefox supports tab groups.
- **Undo everything destructive.** One `u` undoes the last sweep, duplicate close, park, group, read-later drop or removal. The toast is a compact panel with a `u` keycap, an undo button and a thin orange countdown bar for the 10-second window.
- **Quick links.** Seven editable defaults with single-key hotkeys arranged in a fixed 8-column grid (4 columns on narrow windows), so counts stay oriented: 2 links occupy a quarter line, 4 occupy half, 7 fill 7/8, 12 wrap to 1.5 lines. Each link is a quiet bordered tile so columns read evenly; open-tab dots sit at the right edge. `+ add` sits in the section header. Links jump to a tab you already have open, jump only to the exact page, or always open another — per link. Shift forces a fresh page; `Alt`+hotkey, `Alt`-click or middle-click opens a background tab.
- **Saved library.** The footer `[l] saved (N)` button, `l`, or `/read` opens a docked saved panel above the footer. `saved (N)` counts visible rows — named sessions, saved pages and swept sessions — and adds `· D due` only when read-later items are due; a saved or parked session is reflected immediately. Groups are `sessions (S)`, `swept tabs (W)` and `saved pages (P)`, with `read later archive (A)` behind its own header button. The header stays fixed and only the list scrolls inside the panel (thin themed scrollbar, `overscroll-behavior: contain`), so many saved items never create a full-page scrollbar or move the footer. The panel says `read later · nothing due` only when read-later rows exist; named sessions alone show no due strip.
- **Read later.** Saved pages and swept sessions age into review. Opening a saved item keeps it in read later and resets its review timer by default (set `after opening a saved item` to remove on open if you prefer); due items can be kept, dropped with undo, or snoozed until tomorrow 8am, in 3 days, or next Monday 8am. After twice the review period they move to `/read archive` and stay there until you remove them.
- **Themes.** Default dark and light, Catppuccin Mocha and Latte, Nord, Gruvbox dark and light, Tokyo Night, Solarized Light, plus custom tokens and an optional follow-Firefox mode. A subtle ambient glow is derived from each theme's accent; no flash on open.
- **Layout size.** Config → General `layout size` offers `compact`, `normal` (default) and `wide`; each scales text, prompt/row heights and panel widths for dense or 4K displays, is cached for first paint and is included in optional settings sync.
- **Hint row and states.** A quiet first-run command row shows for the first five page opens and hides after you run a command; configurable as auto, always or never. URL BAR shows a muted `URL BAR · esc` pill, `address bar focused · press Esc for shortcuts`, dimmed links/hints and a muted brand dot; NORMAL restores full contrast; INSERT turns orange with a glowing prompt border. A fresh profile explains `press Esc, then ? for keys`; the `?` overlay includes the `Alt+Enter` mute row and Tab-completion hint.
- **Settings sync (off by default, experimental).** Optionally mirrors links, bangs and preferences through Firefox's `storage.sync`; sessions, read-later items and the today line are never synced. Treat it as experimental until two-device sync is verified.

Keymap at a glance:

- `/` search · `1` `2` `3` restore Continue · `s` sweep · `u` undo · `t` today line · `l` saved · `,` config · `?` keys
- Quick links: `g` github · `m` mail · `y` youtube · `c` calendar · `d` drive · `n` notion · `r` reddit (editable) · `Alt`+key, `Alt`-click or middle-click opens in the background
- Saved drawer (read-later items): `k` keep · `x` drop · `z` snooze · `u` undo
- Palette: `Alt+Enter` mute the selected tab · `Shift+Enter` open in a new tab · `Tab` complete a slash command
- Config: `layout size` compact / normal / wide · `hint row` auto / always / never · settings sync off by default (experimental)
- Slash commands: `/tabs` `/hist` `/bm` `/audio` `/mute` `/copy` `/park` `/save` `/link` `/read` `/read archive` `/sweep` `/dupe` `/discard` `/group` (when supported) `/theme` `/config`

Permissions, and only what they are used for:

- `tabs` — list and activate/close/discard/group tabs, recent tabs, stale and duplicate counts, quick-link matching, audio controls.
- `sessions` — recently closed windows and tabs for Continue.
- `bookmarks`, `history` — palette sources and `/bm`, `/hist`.
- `storage` — config, today line, swept/named sessions and saved pages in `storage.local`; opt-in settings sync in `storage.sync`.
- `search` — the final `web` row uses your default search engine.
- `tabGroups` — set names and collapsed state for `/group` titles; it is not shown in the install prompt. No other permissions are requested. The homepage override is a manifest declaration (`chrome_settings_overrides.homepage`) and does not add a permission.

Removed in v3: the optional news reader, container support and all optional host, cookie and top-sites permissions. The manifest has no host permissions and no optional permissions at all.

Privacy: zero network requests by default, no host permissions, no analytics, no telemetry, no accounts, no remote code. `data_collection_permissions.required` is `["none"]`. The only network paths are user-initiated: the web search row, bangs, quick links and optional settings sync through the browser's own account sync when explicitly turned on. Private windows are opt-in through Firefox's **Run in Private Windows** permission; when enabled, regular and private contexts stay isolated — regular new tabs never list private tabs, closed private sessions, private read-later pages or private today/session data, and private windows list only private tabs. Private page data is stored under separate `priv:` keys in `storage.local`.

## Screenshots to capture

1. **URL BAR state** — new tab with the address bar focused, `URL BAR · esc` pill, empty Continue, quick links and hint row.
2. **NORMAL state** — page focused, `NORMAL` pill, 900px prompt, unified Continue list, `+ add` quick-link grid, footer.
3. **INSERT with search overlay** — orange `INSERT` pill and prompt, floating palette over dimmed Continue/quick links, keycap footer hints and result count.
4. **Sweep or park with undo toast** — after `s` or `/park`, footer counts updated, compact toast with `u undo` keycap and orange countdown bar.
5. **Saved dock due view** — saved dock with internal list scroll, fixed due strip and keep/drop buttons, and a snoozed Continue card.
6. **A theme** — one non-default theme (for example Nord or Gruvbox light) showing the same layout with different colours.
