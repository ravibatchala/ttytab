# ttytab — store listing

## Summary (132 characters max)

Keyboard-first new tab: park tabs, clean up with undo, jump to open tabs. Local, no tracking.

## Full description

ttytab is a keyboard-first new tab page for Firefox. It keeps the controls you need in one calm place: a command bar for tabs, bookmarks, history and named sessions, Continue slots for closed windows and parked workspaces, quick links, and a saved library for parked sessions and read-later pages. Everything runs locally. There are no accounts, no analytics, no remote code, no host permissions and no network requests by default.

Opening a new tab puts focus in Firefox’s address bar as usual, so typing works exactly as in stock Firefox; press Esc to switch on the single-key shortcuts. New windows use the same ttytab page too through Firefox’s homepage override (when Homepage and new windows is set to it; Firefox shows its own control for that setting).

What it does:

- **New windows and new tabs.** `chrome_url_overrides.newtab` replaces new tabs, and `chrome_settings_overrides.homepage` points new windows (and the Home button / home startup page) at the same bundled page. Firefox owns and shows the homepage setting; choose Firefox Home, Blank page or Custom URLs in Settings → Home to opt out. No extra permission.
- **Continue.** One rounded list card labelled `continue` with three aligned rows and square `1` `2` `3` keycaps. `pinned slots 1–3` appears only when a named session is pinned. Each row carries a quiet source label (`closed`, `parked`, `saved`, `cleaned`, `snoozed`), a title, tab-count/age metadata, pinned dots and a dim `×` that removes only that row from Continue with undo. Automatically captured closed tabs are filtered by URL (browser/temporary pages, sign-in pages, search results, one-off pages, already-open tabs and duplicates); deliberately parked or saved items are never filtered. Closed windows stay by default; single closed tabs are optional in Config → Tabs. When empty, Continue says `Parked tabs and closed windows appear here.` with a `park tabs` button.
- **Command palette.** Press `/` to search open tabs, bookmarks, history and named sessions. The palette floats under the prompt while Continue and quick links stay in place and dim. Each row has a source tag, match highlighting and context notes. Press `Tab` on a partial slash command to complete it without running it. Live arithmetic gives a `= value` row; a URL or domain gives an `open <url>` row. Recent tabs appear instantly on an empty prompt, preselected so `/` then Enter jumps to where you were.
- **Keyboard.** `space` opens a small page-action menu: `c` clean up, `p` park, `s` saved, `t` today, `Esc` cancel. The next key runs that action or does nothing; it never opens a link. Plain letters (except `u`) and `0`, `4`–`9` open quick links; `Shift` opens a fresh copy and `Alt` opens in a background tab. `u` undo, `1` `2` `3` Continue, `/` search, `,` config and `?` keys stay single key.
- **Parking with preview.** Press `space p`, click `park tabs` in empty Continue (or the footer `park` button once Continue has rows), or run `/park` to pick individual tabs or whole sites from a keyboard-friendly picker. `/park <name>` previews parking all unpinned tabs. Nothing closes until you confirm with Enter or the confirm button. Confirmation shows exactly how many tabs will close. If storage fails or the 50-session limit is reached, nothing is closed and the reason is shown.
- **Sessions that keep.** Saved sessions live under `sessions (S)` in the saved drawer. Named `/park <name>` sessions and unnamed parks stay until you remove them. `/park <name>` targeting an existing session offers to add the selected tabs to it (exact-URL dedupe, re-shows it in Continue, converts a `/save` session to a parked one, fully undoable). Expand any session to reopen just one tab. `/save <name>` keeps tabs open and stores a named workspace. Pinning reserves Continue slot 1, 2 or 3.
- **Clean up and undo.** `s` was retired; `space c` (or `/cleanup`, with `/sweep` still accepted as an alias) cleans up stale tabs into a reversible session. `/dupe` closes exact-URL duplicates, keeping one per group. One `u` undoes the last clean-up, duplicate close, park, add-to-session, group, read-later drop or removal. The toast is a past-tense sentence with a `u undo` button and countdown bar for the 10-second window.
- **Address bar (`tt`).** Type `tt ` in Firefox’s address bar on any page: `tt yt ambient`, `tt gh react`, `tt x firefox`, `tt auth`, or `tt park design` (opens ttytab with `/park design` ready to confirm). Suggestions use compact descriptions and short `open:1` tokens rather than full URLs. The omnibox keyword is fixed to `tt`. Commands never run from the address bar until you press Enter in ttytab.
- **Saved library and read later.** The footer `saved (N)` button opens a docked saved panel above the footer. It has an internal scrollbar and fixed header, so many items never create a full-page scrollbar or move the footer. Sections are `sessions`, `cleaned up tabs`, `saved pages` and `snoozed`; archive is behind `read later archive`. Saved pages age through review: due items can be kept, dropped with undo or snoozed until tomorrow 8am, in 3 days or next Monday 8am. Archived pages can be opened, restored to saved, or removed. `/read <url>` saves a pasted URL; `/read tab` saves the highlighted open tab. `/read archive` shows the archive.
- **Backup.** Config → Data includes `export saved data` and `import saved data` for sessions, cleaned-up tabs, saved pages and archive. Import merges without overwriting, dedupes, reports counts and rejects malformed files. Saved-data backup is available in regular windows only. Config export/import remains separate.
- **Quick links.** Seven editable defaults in an 8-column grid (4 on narrow windows). `+ add` sits in the section header. Links jump to an open tab, jump only to the exact page, or always open another — per link. `Shift` forces a fresh page; `Alt` or middle-click opens in the background. Hotkeys accept any letter except `u`, plus digits `0`, `4`–`9`; existing and imported links keep their keys. Its hotkey is shown in a small boxed keycap like the footer actions. A link named only after its hotkey (for example `x`) shows the hostname (`x.com`) so the tile always has a readable name. Footer, hints, empty states and the `?` overlay include clickable actions.
- **Plain language and onboarding.** Pills read `ADDRESS BAR · esc`, `SHORTCUTS` and `TYPING`; `SHORTCUTS` is quiet status text while `ADDRESS BAR · esc` stays outlined for action. A one-time welcome card explains `Esc`, `/park <name>` and `u`. Empty Continue/saved/archive screens say what appears there and how to create it. A one-time tip appears when 8 or more tabs are open (`press space p to park some`).
- **Themes and layout.** Default dark and light, Catppuccin Mocha and Latte, Nord, Gruvbox dark and light, Tokyo Night, Solarized Light, plus custom tokens and an optional follow-Firefox mode. Config → General `layout size` offers `compact`, `normal` and `wide`. The footer has one status line (`N tabs`, plus `old tabs`/`duplicates` only when there is work to do) and one row of whole-button actions with boxed keycaps: `park p` (only while Continue has rows), `clean up c`, `saved (N) s`, `config ,` and `keys ?`; `press Space, then the letter` is stated once. At narrow widths the buttons become two even columns. The **Today** note lives separately in the lower-right whitespace above the footer, aligned to the chrome’s right edge: empty shows a quiet `today` + boxed `t`; once written, only the large right-aligned sentence and the boxed `t` remain. Clicking it or pressing `space t` edits it in place; `Enter` saves, `Esc` cancels and clicking away saves.

Keymap at a glance:

- `space c` clean up · `space p` park · `space s` saved · `space t` today
- `u` undo · `/` search · `,` config · `?` keys · `1` `2` `3` Continue
- Quick links: `g` github · `m` mail · `y` youtube · `c` calendar · `d` drive · `n` notion · `r` reddit (editable; any letter except `u` or digits `0`, `4`–`9`)
- Palette: `Alt+Enter` mute the selected tab · `Shift+Enter` open in a new tab · `Tab` complete a slash command
- Saved drawer (focused read-later item): `k` keep · `x` drop · `z` snooze · `u` undo
- Config: `layout size` compact / normal / wide · `hint row` auto / always / never · `single closed tabs` hide / show in Continue
- Slash commands: `/tabs` `/hist` `/bm` `/audio` `/copy` `/park` `/save` `/link` `/read` `/read tab` `/read archive` `/cleanup` `/dupe` `/theme` `/config` · additional: `/discard` `/group` (when supported)

Permissions, and only what they are used for:

- `tabs` — list and activate/close/discard/group tabs, recent tabs, stale and duplicate counts, quick-link matching, audio controls.
- `sessions` — recently closed windows and tabs for Continue.
- `bookmarks`, `history` — palette sources and `/bm`, `/hist`.
- `storage` — config, Today note, saved sessions, cleaned-up tabs and read-later data in `storage.local`.
- `search` — the final `web` row uses your default search engine.
- `tabGroups` — set names and collapsed state for `/group` titles; it is not shown in the install prompt. No other permissions are requested. The homepage override is a manifest declaration (`chrome_settings_overrides.homepage`) and does not add a permission.

Removed in v3: the optional news reader, container support and all optional host, cookie and top-sites permissions. The manifest has no host permissions and no optional permissions at all. Settings sync and `/mute` were also removed; `/group` and `/discard` are secondary commands rather than headline features.

Privacy: zero network requests by default, no host permissions, no analytics, no telemetry, no accounts, no remote code. `data_collection_permissions.required` is `["none"]`. The only network paths are user-initiated: the web search row, bangs, quick links and opened saved links. Private windows are opt-in through Firefox’s **Run in Private Windows** permission; when enabled, regular and private contexts stay isolated — regular new tabs never list private tabs, closed private sessions, private saved pages or private today/session data, and private windows list only private tabs. Private page data is stored under separate `priv:` keys in `storage.local`; saved-data backup is disabled in private windows.

## Screenshots to capture

1. **ADDRESS BAR state** — new tab with the address bar focused, `ADDRESS BAR · esc` pill, empty Continue, quick links and hint row.
2. **SHORTCUTS state** — page focused, quiet `SHORTCUTS` pill, 900px prompt, unified Continue list, `+ add` quick-link grid, right-aligned Today note above the footer, footer status line and clickable action buttons.
3. **Park picker and preview** — selected site/tabs and `Close and save 3 tabs? Enter to confirm · Esc cancel`.
4. **TYPING with search overlay** — `TYPING` pill, floating palette over dimmed Continue/quick links, keycap footer and result count.
5. **Saved dock with internal scroll** — sessions, saved pages, snoozed and cleaned-up tabs, fixed due strip.
6. **One-time welcome / theme** — welcome card or a non-default theme showing the same layout.
