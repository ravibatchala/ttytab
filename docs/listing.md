# ttytab — store listing

## Summary (132 characters max)

Keyboard-first new tab: restore closed windows, sweep stale tabs with undo, jump to open tabs. Local, no tracking.

## Full description

ttytab is a keyboard-first new tab page for Firefox. It keeps the one row you need in front of you: a command bar for tabs, bookmarks and history, Continue slots for closed windows, single-key quick links, and a read-later drawer that never deletes anything without a click. Everything runs locally. There are no accounts, no analytics, no remote code and no network requests by default.

What it does:

- **Continue.** Recently closed windows and swept sessions, newest first, with `1`, `2`, `3` to restore. The extension's own new tab pages are ignored.
- **Command palette.** Press `/` to search open tabs, bookmarks and history. Live arithmetic gives a `= value` row; a URL or domain gives an `open <url>` row. `↑` `↓` or `Ctrl+J`/`Ctrl+K` move, `⏎` opens, `Shift+⏎` opens in a new tab, `Esc` clears then leaves insert mode.
- **Recent tabs.** An empty prompt opens with the most recently used tabs, current window first. Type to replace them with search results.
- **Tab debt.** `s` sweeps stale tabs into a reversible session with 10-second undo. `/dupe` closes duplicate copies, keeping one per group. `/discard` unloads stale tabs without closing them.
- **Quick links.** Seven editable defaults with single-key hotkeys. Links jump to a tab you already have open, jump only to the exact page, or always open another — per link. Shift forces a fresh page; middle-click opens in the background.
- **Read later.** Saved pages and swept sessions age into review. Due items can be kept, dropped with undo, or snoozed until tomorrow 8am, in 3 days, or next Monday 8am. After twice the review period they move to `/read archive` and stay there until you remove them.
- **Themes.** Default dark and light, Catppuccin Mocha and Latte, Nord, Gruvbox dark and light, plus custom tokens and an optional follow-Firefox mode. No flash on open.
- **Containers (optional).** Show container colours and open links or restored sessions in a container when you enable it.

Keymap at a glance:

- `/` search · `1` `2` `3` restore Continue · `s` sweep · `u` undo · `t` today line · `l` read later · `,` config · `?` keys
- Quick links: `g` github · `m` mail · `y` youtube · `c` calendar · `d` drive · `n` notion · `r` reddit (editable)
- Read later drawer: `k` keep · `x` drop · `z` snooze
- Slash commands: `/tabs` `/hist` `/bm` `/read` `/read archive` `/sweep` `/dupe` `/discard` `/theme` `/news` `/config`

Permissions, and only what they are used for:

- `tabs` — list and activate/close tabs, stale and duplicate counts, recent tabs, quick-link matching.
- `sessions` — recently closed windows and tabs for Continue.
- `topSites` — suggestions when adding a quick link.
- `bookmarks`, `history` — palette sources and `/bm`, `/hist`.
- `storage` — config, today line, swept sessions and saved pages, all in `storage.local`.
- `search` — the final `web` row uses your default search engine.
- `contextualIdentities` — container names and colours; the feature is off by default.
- Optional `cookies` — only requested from the config click that enables opening links in containers.
- Optional `http://*/*` and `https://*/*` — only requested for feed origins you add and enable for News.

Privacy: zero network requests by default, no analytics, no telemetry, no accounts, no remote code. `data_collection_permissions.required` is `["none"]`. The only network paths are user-initiated: the web search row, quick links, and news feeds you explicitly enable.

## Screenshots to capture

1. **URL BAR state** — new tab with the address bar focused, badge `URL BAR · esc`, empty Continue and the `press ? for keys` hint.
2. **NORMAL state** — page focused, badge `NORMAL`, quick links in accent, Continue card.
3. **INSERT with palette** — `/` open, several tab/bookmark/history rows, `⏎ open` footer.
4. **Sweep with undo toast** — after `s`, footer counts updated, toast `swept N tabs · u undo`.
5. **A theme** — one non-default theme (for example Nord or Gruvbox light) showing the same layout with different colours.
