import { SOURCES, DEFAULT_SETTINGS, fallbackLinks } from './lib.js';

// Test buttons open the same link the popup would build, for a well-known paper.
const TEST_ARTICLE = {
  doi: '10.1038/nature12373',
  meta: { title: 'Nanometre-scale thermometry in a living cell', journal: 'Nature', year: 2013, volume: '500', issue: '7460', pages: '54-58', issn: '0028-0836', lastNames: ['Kucsko'] },
  page: null,
};
const TEST_LABEL = { proxyPrefix: 'Open through my library', resolverBase: 'Find it at my library', illBase: 'Request through interlibrary loan' };

const ext = globalThis.browser ?? globalThis.chrome;
const storage = ext?.storage?.sync;
const FIELDS = ['email', 'openalexKey', 'coreKey', 'proxyPrefix', 'resolverBase', 'illBase', 'myName'];
const ALL_SITES = { origins: ['https://*/*', 'http://*/*'] };
const $ = (id) => document.getElementById(id);

async function init() {
  const s = storage ? { ...DEFAULT_SETTINGS, ...(await storage.get(DEFAULT_SETTINGS)) } : { ...DEFAULT_SETTINGS };
  for (const f of FIELDS) $(f).value = s[f] || '';

  // The badge only counts as on if the site permission is still granted (it can be revoked in the browser).
  const granted = ext?.permissions ? await ext.permissions.contains(ALL_SITES) : false;
  $('badge').checked = Boolean(s.badge && granted);

  // The permission prompt has to open straight from the click, so this can't wait for the Save button.
  $('badge').addEventListener('change', async (e) => {
    if (!ext?.permissions) return;
    if (e.target.checked) {
      const ok = await ext.permissions.request(ALL_SITES);
      e.target.checked = ok;
      $('saved').textContent = ok ? 'Badge on. Remember to save.' : 'Badge needs access to websites, so it stays off.';
    } else {
      await ext.permissions.remove(ALL_SITES);
    }
  });

  for (const src of SOURCES) {
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: s.disabled?.[src.id] !== true });
    box.dataset.id = src.id;
    const label = Object.assign(document.createElement('label'), { className: 'check' });
    label.append(box, ` ${src.name}`);
    $('toggles').append(label);
  }

  for (const btn of document.querySelectorAll('.test-link')) {
    btn.addEventListener('click', () => {
      const field = btn.dataset.field;
      const value = $(field).value.trim();
      if (!/^https?:\/\//i.test(value)) {
        $('test-msg').textContent = 'Paste an address starting with https:// first.';
        $(field).focus();
        return;
      }
      const link = fallbackLinks(TEST_ARTICLE, { ...DEFAULT_SETTINGS, [field]: value }).find((l) => l.label === TEST_LABEL[field]);
      window.open(link.url, '_blank', 'noopener');
      $('test-msg').textContent = field === 'proxyPrefix'
        ? 'Opened a test tab. You should see your library login, then the example article in Nature. If you see an error, check the address ends in url= (or similar).'
        : 'Opened a test tab. You should see your library page for the example article in Nature. If you see an error, try removing everything after the "?".';
    });
  }

  if (location.hash === '#library-help') $('library-help').open = true;

  $('settings').addEventListener('submit', async (e) => {
    e.preventDefault();
    const bad = ['proxyPrefix', 'resolverBase', 'illBase'].find((f) => $(f).value.trim() && !/^https?:\/\//i.test($(f).value.trim()));
    if (bad) { $('saved').textContent = 'Library addresses must start with https:// or http://.'; $(bad).focus(); return; }
    const next = { disabled: {}, badge: $('badge').checked };
    for (const f of FIELDS) next[f] = $(f).value.trim();
    for (const box of $('toggles').querySelectorAll('input')) if (!box.checked) next.disabled[box.dataset.id] = true;
    if (storage) await storage.set(next);
    $('saved').textContent = storage ? 'Saved.' : 'Not running as an extension, nothing saved.';
  });
}

init();
