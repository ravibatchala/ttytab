// First-run defaults only. Everything else lives in the new tab page.
const DEFAULT_LINKS = [
  { id: 'github', name: 'github', url: 'https://github.com', hotkey: 'g', container: null },
  { id: 'mail', name: 'mail', url: 'https://mail.google.com', hotkey: 'm', container: null },
  { id: 'youtube', name: 'youtube', url: 'https://youtube.com', hotkey: 'y', container: null },
  { id: 'calendar', name: 'calendar', url: 'https://calendar.google.com', hotkey: 'c', container: null },
  { id: 'drive', name: 'drive', url: 'https://drive.google.com', hotkey: 'd', container: null },
  { id: 'notion', name: 'notion', url: 'https://notion.so', hotkey: 'n', container: null },
  { id: 'reddit', name: 'reddit', url: 'https://reddit.com', hotkey: 'r', container: null }
];

const DEFAULT_CONFIG = {
  theme: 'auto',
  clock12h: false,
  staleDays: 3,
  tabScope: 'window',
  jumpToExisting: true,
  sweptMax: 20,
  sweptRetentionDays: 30,
  links: DEFAULT_LINKS,
  news: { enabled: false, feeds: [] },
  containers: { enabled: false, openInContainer: false }
};

browser.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install') return;
  const stored = await browser.storage.local.get('config');
  if (!stored.config) {
    await browser.storage.local.set({ config: DEFAULT_CONFIG });
  }
});
