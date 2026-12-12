// Core logic: DOI parsing, metadata lookup and open-access sources.
// Everything here is plain functions so it can be tested outside the extension.

const DOI_RE = /10\.\d{4,9}\/[^\s"'<>]+/i;

// Domains we never link to, even if a source lists them.
const BLOCKED_HOSTS = ['scihub', 'lib-gen', 'libray.lol', 'zlib', 'anna-archive'];

// Generous because results show as each source answers, and Europe PMC sometimes takes 10+ seconds.
const TIMEOUT_MS = 20000;

/** Pull a clean DOI out of a string (URL, "doi:..." text, meta value). */
export function extractDoi(text) {
  if (!text) return null;
  let s = String(text);
  try { s = decodeURIComponent(s); } catch { /* keep as is */ }
  const m = s.match(DOI_RE);
  if (!m) return null;
  let doi = m[0].split(/[?#]/)[0];
  // Publisher URL suffixes that are not part of the DOI.
  doi = doi.replace(/\/(full|pdf|epdf|abstract|abs|fulltext|summary|html|references|figures|meta)(\/.*)?$/i, '');
  doi = doi.replace(/\.pdf$/i, '');
  doi = doi.replace(/[.,;:]+$/, '');
  // Drop a trailing ")" that has no matching "(" inside the DOI.
  while (doi.endsWith(')') && (doi.match(/\(/g) || []).length < (doi.match(/\)/g) || []).length) {
    doi = doi.slice(0, -1);
  }
  return doi.toLowerCase();
}

/** Lowercase, strip accents and punctuation, for comparing titles. */
export function normalizeTitle(t) {
  return String(t || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/<[^>]+>/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function familyName(name) {
  const n = normalizeTitle(name);
  // "LeCun, Yann" -> "lecun yann"; "Yann LeCun" -> "yann lecun". Take both ends.
  const parts = n.split(' ').filter(Boolean);
  return parts;
}

/** True when two author lists share at least one family name. */
export function authorsOverlap(a, b) {
  if (!a?.length || !b?.length) return false;
  const setA = new Set(a.flatMap(familyName).filter((p) => p.length > 2));
  return b.flatMap(familyName).some((p) => p.length > 2 && setA.has(p));
}

export function isSafeUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    return !BLOCKED_HOSTS.some((h) => u.hostname.includes(h));
  } catch {
    return false;
  }
}

async function getJson(url, fetchImpl, headers = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal, headers: { Accept: 'application/json', ...headers } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function getText(url, fetchImpl) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/** Title, authors and year from Crossref, used for the arXiv search and the author email. */
export async function crossrefMeta(doi, fetchImpl = fetch) {
  const data = await getJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, fetchImpl);
  const w = data?.message;
  if (!w) return null;
  return {
    title: (w.title || [])[0] || '',
    authors: (w.author || []).map((a) => [a.given, a.family].filter(Boolean).join(' ')).filter(Boolean),
    lastNames: (w.author || []).map((a) => a.family).filter(Boolean),
    year: w.issued?.['date-parts']?.[0]?.[0] || null,
    journal: (w['container-title'] || [])[0] || '',
    issn: (w.ISSN || [])[0] || '',
    volume: w.volume || '',
    issue: w.issue || '',
    pages: w.page || '',
  };
}

// Each source returns a list of { url, kind: 'pdf' | 'page', version?, host? }.

export const SOURCES = [
  {
    id: 'unpaywall',
    name: 'Unpaywall',
    needs: (s) => (s.email ? null : 'Add your email in Settings to use Unpaywall'),
    async find({ doi }, s, f) {
      const d = await getJson(`https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(s.email)}`, f);
      return (d?.oa_locations || []).map((l) => ({
        url: l.url_for_pdf || l.url_for_landing_page || l.url,
        kind: l.url_for_pdf ? 'pdf' : 'page',
        version: l.version,
        host: l.repository_institution || l.host_type,
      }));
    },
  },
  {
    id: 'openalex',
    name: 'OpenAlex',
    async find({ doi }, s, f) {
      const key = s.openalexKey ? `&api_key=${encodeURIComponent(s.openalexKey)}` : '';
      const d = await getJson(`https://api.openalex.org/works/doi:${encodeURIComponent(doi)}?select=locations${key}`, f);
      return (d?.locations || []).filter((l) => l.is_oa).map((l) => ({
        url: l.pdf_url || l.landing_page_url,
        kind: l.pdf_url ? 'pdf' : 'page',
        version: l.version,
        host: l.source?.display_name,
      }));
    },
  },
  {
    id: 'europepmc',
    name: 'Europe PMC',
    async find({ doi }, s, f) {
      const q = encodeURIComponent(`DOI:"${doi}"`);
      const d = await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${q}&format=json&resultType=core`, f);
      const r = d?.resultList?.result?.[0];
      if (!r) return [];
      return (r.fullTextUrlList?.fullTextUrl || [])
        .filter((u) => u.availabilityCode === 'OA' || u.availabilityCode === 'F')
        .map((u) => ({
          url: u.url,
          kind: u.documentStyle === 'pdf' ? 'pdf' : 'page',
          host: u.site,
        }));
    },
  },
  {
    id: 'semanticscholar',
    name: 'Semantic Scholar',
    async find({ doi }, s, f) {
      const d = await getJson(`https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURI(doi)}?fields=openAccessPdf`, f);
      const url = d?.openAccessPdf?.url;
      return url ? [{ url, kind: 'pdf', host: 'Semantic Scholar' }] : [];
    },
  },
  {
    id: 'core',
    name: 'CORE',
    async find({ doi, meta }, s, f) {
      const headers = s.coreKey ? { Authorization: `Bearer ${s.coreKey}` } : {};
      const d = await getJson(`https://api.core.ac.uk/v3/search/works?q=${encodeURIComponent(`doi:"${doi}"`)}&limit=10`, f, headers);
      const want = meta?.title ? normalizeTitle(meta.title) : null;
      // CORE sometimes tags theses that cite a paper with that paper's DOI, so the title has to match too.
      return (d?.results || [])
        .filter((r) => String(r.doi || '').toLowerCase() === doi && r.downloadUrl && (!want || normalizeTitle(r.title) === want))
        .map((r) => ({ url: r.downloadUrl, kind: 'pdf', host: 'CORE' }));
    },
  },
  {
    id: 'preprints',
    name: 'bioRxiv / medRxiv',
    async find({ doi }, s, f) {
      const out = [];
      for (const server of ['biorxiv', 'medrxiv']) {
        const d = await getJson(`https://api.biorxiv.org/pubs/${server}/${encodeURI(doi)}`, f);
        for (const p of d?.collection || []) {
          if (String(p.published_doi).toLowerCase() !== doi || !p.preprint_doi) continue;
          out.push({ url: `https://doi.org/${p.preprint_doi}`, kind: 'page', version: 'preprint', host: p.preprint_platform });
        }
      }
      return out;
    },
  },
  {
    id: 'zenodo',
    name: 'Zenodo (title match)',
    needs: (s, meta) => (meta?.title ? null : 'Needs the paper title'),
    async find({ meta }, s, f) {
      const q = `title:"${normalizeTitle(meta.title).split(' ').slice(0, 20).join(' ')}"`;
      const d = await getJson(`https://zenodo.org/api/records?q=${encodeURIComponent(q)}&size=10`, f);
      const want = normalizeTitle(meta.title);
      // Zenodo has uploads that reuse famous titles, so a shared author is required.
      return (d?.hits?.hits || [])
        .filter((h) => h.metadata?.access_right === 'open' &&
          normalizeTitle(h.metadata.title) === want &&
          authorsOverlap(meta.authors, (h.metadata.creators || []).map((c) => c.name)))
        .map((h) => ({ url: h.links?.self_html, kind: 'page', host: 'Zenodo' }));
    },
  },
  {
    id: 'arxiv',
    name: 'arXiv (title match)',
    needs: (s, meta) => (meta?.title ? null : 'Needs the paper title'),
    async find({ meta }, s, f) {
      const words = normalizeTitle(meta.title).split(' ').slice(0, 20).join(' ');
      const xml = await getText(`https://export.arxiv.org/api/query?search_query=${encodeURIComponent(`ti:"${words}"`)}&max_results=5`, f);
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      const want = normalizeTitle(meta.title);
      const out = [];
      for (const e of doc.getElementsByTagName('entry')) {
        const title = e.getElementsByTagName('title')[0]?.textContent || '';
        const authors = [...e.getElementsByTagName('name')].map((n) => n.textContent);
        // Exact title plus a shared author, so "Deep learning" does not match any paper with that title.
        if (normalizeTitle(title) !== want || !authorsOverlap(meta.authors, authors)) continue;
        const pdf = [...e.getElementsByTagName('link')].find((l) => l.getAttribute('title') === 'pdf');
        const id = e.getElementsByTagName('id')[0]?.textContent;
        out.push({ url: pdf?.getAttribute('href') || id, kind: pdf ? 'pdf' : 'page', version: 'preprint', host: 'arXiv' });
      }
      return out;
    },
  },
];

function canonical(url) {
  try {
    const u = new URL(url);
    u.protocol = 'https:';
    u.hash = '';
    return u.toString().replace(/\/$/, '').toLowerCase();
  } catch {
    return url;
  }
}

/**
 * Ask every source. onUpdate(statusById, links) is called as each finishes.
 * Status is one of: 'pending', 'found', 'none', 'skipped: why', 'error: why'.
 */
export async function findCopies({ doi, meta }, settings, onUpdate = () => {}, fetchImpl = fetch) {
  const status = {};
  const links = new Map();
  const enabled = SOURCES.filter((src) => settings.disabled?.[src.id] !== true);
  const push = () => onUpdate({ ...status }, [...links.values()]);

  await Promise.all(enabled.map(async (src) => {
    const why = src.needs?.(settings, meta);
    if (why) { status[src.id] = `skipped: ${why}`; push(); return; }
    status[src.id] = 'pending';
    push();
    try {
      const found = (await src.find({ doi, meta }, settings, fetchImpl)).filter((l) => l.url && isSafeUrl(l.url));
      for (const l of found) {
        const key = canonical(l.url);
        const prev = links.get(key);
        if (prev) { if (!prev.sources.includes(src.name)) prev.sources.push(src.name); }
        else links.set(key, { ...l, sources: [src.name] });
      }
      status[src.id] = found.length ? 'found' : 'none';
    } catch (err) {
      status[src.id] = `error: ${err.name === 'AbortError' ? 'timed out' : err.message}`;
    }
    push();
  }));

  // PDFs first, then published versions before preprints.
  const rank = { publishedVersion: 0, acceptedVersion: 1, submittedVersion: 2, preprint: 2 };
  const sorted = [...links.values()].sort((a, b) =>
    (a.kind === 'pdf' ? 0 : 1) - (b.kind === 'pdf' ? 0 : 1) ||
    (rank[a.version] ?? 1) - (rank[b.version] ?? 1) ||
    b.sources.length - a.sources.length);
  onUpdate({ ...status }, sorted);
  return { status, links: sorted };
}

/**
 * An OpenURL for a library's link resolver or interlibrary loan form, with the article details filled in.
 * Sends both OpenURL 1.0 keys and the older 0.1 keys, since ILLiad and some resolvers only read the old ones.
 */
export function buildOpenUrl(base, { doi, meta, page }) {
  const title = meta?.title || page?.title || '';
  const p = new URLSearchParams();
  const add = (k, v) => { if (v) p.append(k, v); };
  add('url_ver', 'Z39.88-2004');
  add('rft_val_fmt', 'info:ofi/fmt:kev:mtx:journal');
  add('rft.genre', 'article');
  add('rft_id', `info:doi/${doi}`);
  add('rft.atitle', title);
  add('rft.jtitle', meta?.journal);
  add('rft.issn', meta?.issn);
  add('rft.date', meta?.year);
  add('rft.volume', meta?.volume);
  add('rft.issue', meta?.issue);
  add('rft.pages', meta?.pages);
  add('rft.aulast', meta?.lastNames?.[0]);
  add('genre', 'article');
  add('id', `doi:${doi}`);
  add('atitle', title);
  add('title', meta?.journal);
  add('issn', meta?.issn);
  add('date', meta?.year);
  add('volume', meta?.volume);
  add('issue', meta?.issue);
  add('pages', meta?.pages);
  add('aulast', meta?.lastNames?.[0]);
  return base + (base.includes('?') ? (/[?&]$/.test(base) ? '' : '&') : '?') + p.toString();
}

/** Links for when no free copy exists. */
export function fallbackLinks({ doi, meta, page }, settings) {
  const title = meta?.title || page?.title || '';
  const out = [];
  if (settings.proxyPrefix) {
    out.push({ label: 'Open through my library', url: settings.proxyPrefix + `https://doi.org/${doi}` });
  }
  if (settings.resolverBase) {
    out.push({ label: 'Find it at my library', url: buildOpenUrl(settings.resolverBase, { doi, meta, page }) });
  }
  if (settings.illBase) {
    out.push({ label: 'Request through interlibrary loan', url: buildOpenUrl(settings.illBase, { doi, meta, page }) });
  }
  if (title) {
    out.push({ label: 'Google Scholar (check "All versions")', url: `https://scholar.google.com/scholar?q=${encodeURIComponent(`"${title}"`)}` });
    out.push({ label: 'Internet Archive Scholar', url: `https://scholar.archive.org/search?q=${encodeURIComponent(`"${title}"`)}` });
  }
  out.push({ label: 'CORE search', url: `https://core.ac.uk/search?q=${encodeURIComponent(`doi:"${doi}"`)}` });
  // Settings are typed by the user, but never turn them into javascript: or other odd links.
  return out.filter((l) => isSafeUrl(l.url));
}

/** Sources the toolbar badge asks on every article page: fast, generous rate limits, DOI lookups only. */
export const BADGE_SOURCES = ['unpaywall', 'openalex', 'europepmc'];

/** A polite request for a copy, addressed to the corresponding author when the page lists one. */
export function authorEmailParts({ doi, meta, page }, settings) {
  const title = meta?.title || page?.title || 'your paper';
  const to = page?.authorEmail || '';
  const name = settings.myName ? `\n\nBest regards,\n${settings.myName}` : '\n\nBest regards,';
  const subject = `Request for a copy of "${title}"`;
  const body =
    `Dear author,\n\nI came across your paper "${title}" (https://doi.org/${doi}) ` +
    `but I don't have access to it through a subscription. ` +
    `Would you be willing to share a copy, such as your accepted manuscript?\n\nThank you for your time.${name}`;
  return { to, subject, body };
}

/** Opens in the computer's email app. Only works when one is set up. */
export function authorEmail(article, settings) {
  const { to, subject, body } = authorEmailParts(article, settings);
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** The same draft as a compose window in Gmail or Outlook on the web, which need no email app. */
export function webmailCompose(article, settings) {
  const { to, subject, body } = authorEmailParts(article, settings);
  // encodeURIComponent writes spaces as %20; some webmail shows the "+" from URLSearchParams literally.
  const q = (pairs) => Object.entries(pairs).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return {
    gmail: `https://mail.google.com/mail/?${q({ view: 'cm', fs: '1', to, su: subject, body })}`,
    outlook: `https://outlook.office.com/mail/deeplink/compose?${q({ to, subject, body })}`,
  };
}

export const DEFAULT_SETTINGS = {
  email: '', openalexKey: '', coreKey: '', proxyPrefix: '', resolverBase: '', illBase: '', myName: '', badge: false, disabled: {},
};
