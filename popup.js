import { extractDoi, crossrefMeta, findCopies, fallbackLinks, authorEmail, authorEmailParts, webmailCompose, SOURCES, DEFAULT_SETTINGS } from './lib.js';
import { scanPage } from './scan.js';

const ext = globalThis.browser ?? globalThis.chrome;
const inExtension = Boolean(ext?.runtime?.id);
const $ = (id) => document.getElementById(id);

// A known open-access paper, used by "Try an example".
const EXAMPLE_DOI = '10.1038/nature12373';

async function loadSettings() {
  if (!inExtension) return { ...DEFAULT_SETTINGS };
  const stored = await ext.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function readTab() {
  // popup.html?doi=... (tests, or the welcome page's example) skips reading the tab.
  const qp = new URLSearchParams(location.search).get('doi');
  if (qp || !inExtension) return { url: '', doiHints: [qp || ''], title: '', authorEmail: '' };
  const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
  try {
    const [res] = await ext.scripting.executeScript({ target: { tabId: tab.id }, func: scanPage });
    return res.result;
  } catch {
    // Browser pages, PDFs viewers and stores cannot be scripted; fall back to the URL.
    return { url: tab.url, doiHints: [tab.url], title: tab.title || '', authorEmail: '' };
  }
}

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k != null));
  return e;
}

const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8 7h9v9"/></svg>';

const ICONS = {
  idle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 8h.01M12 11v5"/></svg>',
  invalid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 8h.01M12 11v5"/></svg>',
  searching: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 3a9 9 0 1 0 9 9"/></svg>',
  found: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  none: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 7v6M12 17h.01"/></svg>',
};

// One place that sets what the status card says, its color and its hint.
function setState(state, summary, hint = '') {
  $('status').dataset.state = state;
  $('status-icon').innerHTML = ICONS[state];
  $('summary').textContent = summary;
  $('hint').textContent = hint;
  $('guide').hidden = !(state === 'idle' || state === 'invalid');
}

function linkCard(url, label, sub, kind) {
  const a = el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' });
  if (kind) a.append(el('span', { className: `kind ${kind === 'PDF' ? 'pdf' : ''}`, textContent: kind }));
  a.append(el('span', { className: 'body' },
    el('span', { className: 'label', textContent: label }),
    sub ? el('span', { className: 'sub', textContent: sub, title: sub }) : null));
  const arrow = el('span', { className: 'arrow' });
  arrow.innerHTML = ARROW;
  a.append(arrow);
  return el('li', { className: 'result' }, a);
}

const VERSION_LABEL = {
  publishedVersion: 'Published version',
  acceptedVersion: 'Accepted manuscript',
  submittedVersion: 'Preprint',
  preprint: 'Preprint',
};

function renderStatus(status) {
  const list = $('sources');
  list.replaceChildren();
  for (const src of SOURCES) {
    const s = status[src.id];
    if (!s) continue;
    const [kind, ...rest] = s.split(': ');
    const text = { pending: 'checking…', found: 'found', none: 'no copy' }[kind] || rest.join(': ');
    list.append(el('li', { className: `st-${kind}` }, el('span', { textContent: src.name }), el('span', { className: 'st', textContent: text })));
  }
}

function renderLinks(links) {
  const box = $('results');
  box.replaceChildren();
  for (const l of links) {
    let host = '';
    try { host = new URL(l.url).hostname.replace(/^www\./, ''); } catch { /* ignore */ }
    box.append(linkCard(l.url, VERSION_LABEL[l.version] || 'Free copy', `${host} · via ${l.sources.join(', ')}`, l.kind === 'pdf' ? 'PDF' : 'PAGE'));
  }
}

async function run(doi, page, settings) {
  $('doi').value = doi;
  $('found').hidden = false;
  $('results').replaceChildren();
  $('title').textContent = '';
  $('fallback').hidden = true;
  setState('searching', 'Looking for free copies…', 'Checking open-access sources. Results appear as each one answers.');

  let meta = null;
  try { meta = await crossrefMeta(doi); } catch { /* title is optional */ }
  $('title').textContent = meta?.title || page.title || '';

  const { status, links } = await findCopies({ doi, meta }, settings, (st, ls) => { renderStatus(st); renderLinks(ls); });

  const failed = Object.values(status).filter((s) => s.startsWith('error')).length;
  if (links.length) {
    setState('found', `${links.length} free ${links.length === 1 ? 'copy' : 'copies'} found.`,
      'An accepted manuscript has the same content as the published version, without the journal\'s layout.');
  } else if (failed) {
    setState('none', 'No free copy found yet.',
      `${failed} ${failed === 1 ? 'source' : 'sources'} could not be reached, so try again later. Meanwhile, the options below may help.`);
  } else {
    setState('none', 'No free copy found.', 'Try your library, or ask the author. Researchers are usually glad to share their work.');
  }

  const fb = $('fallback-links');
  fb.replaceChildren();
  for (const f of fallbackLinks({ doi, meta, page }, settings)) fb.append(linkCard(f.url, f.label));
  fb.append(emailRow({ doi, meta, page }, settings));
  if (!settings.proxyPrefix && !settings.resolverBase) {
    const setup = el('a', { href: '#', textContent: 'Set up your library (step-by-step guide)' });
    setup.addEventListener('click', (e) => { e.preventDefault(); openPage('options.html#library-help'); });
    fb.append(el('li', { className: 'setup-library' }, 'At a university or hospital? ', setup));
  }
  $('fallback').hidden = false;
}

// The author-request email: one row, with a button for each way people actually send email.
// A plain mailto: link does nothing on computers with no email app set up, so webmail comes first.
function emailRow(article, settings) {
  const web = webmailCompose(article, settings);
  const { to, subject, body } = authorEmailParts(article, settings);
  const webBtn = (url, text, title) => el('a', { className: 'button mini', href: url, target: '_blank', rel: 'noopener noreferrer', textContent: text, title });

  // No target here: the popup hands mailto: to the email app without opening an empty tab.
  const app = el('a', { className: 'button mini', href: authorEmail(article, settings), textContent: 'Email app', title: 'Open in your computer\'s email app (Outlook, Mail…)' });

  const copy = el('button', { type: 'button', className: 'button mini', textContent: 'Copy text', title: 'Copy the email to paste anywhere' });
  copy.addEventListener('click', async () => {
    const text = `${to ? `To: ${to}\n` : ''}Subject: ${subject}\n\n${body}`;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      // Older way, for when the browser refuses the clipboard API.
      const area = el('textarea', { value: text });
      area.style.cssText = 'position:fixed;opacity:0';
      document.body.append(area);
      area.select();
      ok = document.execCommand('copy');
      area.remove();
    }
    copy.textContent = ok ? 'Copied!' : 'Copy failed';
    setTimeout(() => { copy.textContent = 'Copy text'; }, 1800);
  });

  return el('li', { className: 'email-row' },
    el('span', { className: 'label', textContent: article.page?.authorEmail ? 'Email the corresponding author' : 'Draft an email to the author' }),
    el('span', { className: 'sub', textContent: to ? `to ${to} · open the draft in:` : 'a polite request for a copy. open the draft in:' }),
    el('span', { className: 'email-actions' },
      webBtn(web.gmail, 'Gmail', 'Open the draft in Gmail'),
      webBtn(web.outlook, 'Outlook', 'Open the draft in Outlook on the web (school or work accounts)'),
      app, copy));
}

function openPage(file) {
  if (inExtension) ext.tabs.create({ url: ext.runtime.getURL(file) });
  else location.href = file;
}

async function main() {
  const settings = await loadSettings();
  $('open-settings').addEventListener('click', (e) => {
    e.preventDefault();
    if (inExtension) ext.runtime.openOptionsPage(); else location.href = 'options.html';
  });
  $('open-welcome').addEventListener('click', (e) => { e.preventDefault(); openPage('welcome.html'); });
  $('close-popup').addEventListener('click', () => window.close());
  $('open-help').addEventListener('click', (e) => { e.preventDefault(); $('guide').hidden = !$('guide').hidden; });

  const page = await readTab();
  const doi = page.doiHints.map(extractDoi).find(Boolean);

  $('manual').addEventListener('submit', (e) => {
    e.preventDefault();
    const d = extractDoi($('doi').value);
    if (d) run(d, page, settings);
    else setState('invalid', 'That doesn\'t look like a DOI.', 'DOIs start with "10.", for example 10.1038/nature12373. You can also paste the article\'s web address.');
  });
  $('try-example').addEventListener('click', () => run(EXAMPLE_DOI, page, settings));

  if (doi) run(doi, page, settings);
  else setState('idle', 'No article found on this page.', 'Paste a DOI or article link above, or open an article and click the icon again.');
}

main();
