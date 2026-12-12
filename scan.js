// Injected into the article tab with scripting.executeScript, so it must not use anything from outside itself.
// Reads only the citation metadata publishers put in <meta> tags, so DOIs from the reference list are never picked up.
export function scanPage() {
  const meta = (names) => {
    for (const n of names) {
      const el = document.querySelector(`meta[name="${n}" i], meta[property="${n}" i]`);
      if (el?.content) return el.content.trim();
    }
    return '';
  };
  const metaDoi = meta(['citation_doi', 'dc.identifier', 'dc.Identifier', 'prism.doi', 'bepress_citation_doi', 'rft_id']);
  return {
    url: location.href,
    // The badge only trusts metaDoi; the popup also tries the canonical link and the address.
    metaDoi,
    doiHints: [metaDoi, document.querySelector('link[rel="canonical"]')?.href || '', location.href],
    title: meta(['citation_title', 'dc.title', 'og:title']) || document.title,
    authorEmail: meta(['citation_author_email']),
  };
}
