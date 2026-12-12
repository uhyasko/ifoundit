// Opt-in toolbar badge: on article pages, shows how many free copies exist before you click.
// Does nothing unless the user turned it on in Settings and granted access to websites.
import { extractDoi, findCopies, SOURCES, BADGE_SOURCES, DEFAULT_SETTINGS } from './lib.js';
import { scanPage } from './scan.js';

const ext = globalThis.browser ?? globalThis.chrome;
const CACHE_KEY = 'badgeCache';
const CACHE_MAX = 300;

async function cachedCount(doi) {
  const store = ext.storage.session;
  if (!store) return undefined;
  const cache = (await store.get(CACHE_KEY))[CACHE_KEY] || {};
  return cache[doi];
}

async function saveCount(doi, count) {
  const store = ext.storage.session;
  if (!store) return;
  const cache = (await store.get(CACHE_KEY))[CACHE_KEY] || {};
  cache[doi] = count;
  const keys = Object.keys(cache);
  for (const k of keys.slice(0, Math.max(0, keys.length - CACHE_MAX))) delete cache[k];
  await store.set({ [CACHE_KEY]: cache });
}

async function setBadge(tabId, count) {
  await ext.action.setBadgeText({ tabId, text: count ? String(count) : '' });
  if (count) {
    await ext.action.setBadgeBackgroundColor({ tabId, color: '#15803d' });
    await ext.action.setBadgeTextColor?.({ tabId, color: '#ffffff' });
    await ext.action.setTitle({ tabId, title: `${count} free ${count === 1 ? 'copy' : 'copies'} found. click to see them.` });
  } else {
    await ext.action.setTitle({ tabId, title: 'find a free copy' });
  }
}

async function check(tabId, url) {
  const stored = await ext.storage.sync.get(DEFAULT_SETTINGS);
  const settings = { ...DEFAULT_SETTINGS, ...stored };
  if (!settings.badge) return;
  if (!(await ext.permissions.contains({ origins: [`${new URL(url).origin}/*`] }))) return;

  let page;
  try {
    [{ result: page }] = await ext.scripting.executeScript({ target: { tabId }, func: scanPage });
  } catch {
    return; // Pages the browser won't let extensions read.
  }
  // Only pages that declare a DOI in their citation metadata, so ordinary browsing sends nothing.
  const doi = extractDoi(page?.metaDoi);
  if (!doi) { await setBadge(tabId, 0); return; }

  let count = await cachedCount(doi);
  if (count === undefined) {
    const disabled = { ...settings.disabled };
    for (const src of SOURCES) if (!BADGE_SOURCES.includes(src.id)) disabled[src.id] = true;
    const { status, links } = await findCopies({ doi, meta: null }, { ...settings, disabled });
    count = links.length;
    // Don't remember "none" when a source failed; it may just have been down.
    if (count || !Object.values(status).some((s) => s.startsWith('error'))) await saveCount(doi, count);
  }
  await setBadge(tabId, count);
}

// First install: open the getting-started page (pinning, how it works, optional settings).
ext.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') ext.tabs.create({ url: ext.runtime.getURL('welcome.html') });
});

ext.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== 'complete' || !/^https?:/.test(tab.url || '')) return;
  check(tabId, tab.url).catch(() => {});
});
