// First-run defaults only. Everything else lives in the ttytab page.
const DEFAULT_LINKS = [
  { id: 'github', name: 'github', url: 'https://github.com', hotkey: 'g', whenOpen: 'jump' },
  { id: 'mail', name: 'mail', url: 'https://mail.google.com', hotkey: 'm', whenOpen: 'jump' },
  { id: 'youtube', name: 'youtube', url: 'https://youtube.com', hotkey: 'y', whenOpen: 'jump' },
  { id: 'calendar', name: 'calendar', url: 'https://calendar.google.com', hotkey: 'c', whenOpen: 'jump' },
  { id: 'drive', name: 'drive', url: 'https://drive.google.com', hotkey: 'd', whenOpen: 'jump' },
  { id: 'notion', name: 'notion', url: 'https://notion.so', hotkey: 'n', whenOpen: 'jump' },
  { id: 'reddit', name: 'reddit', url: 'https://reddit.com', hotkey: 'r', whenOpen: 'jump' }
];

const DEFAULT_CONFIG = {
  theme: 'auto',
  clock12h: false,
  staleDays: 3,
  tabScope: 'window',
  jumpToExisting: true,
  sweptMax: 20,
  sweptRetentionDays: 30,
  links: DEFAULT_LINKS
};

browser.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install') return;
  const stored = await browser.storage.local.get('config');
  if (!stored.config) {
    await browser.storage.local.set({ config: DEFAULT_CONFIG });
  }
});
