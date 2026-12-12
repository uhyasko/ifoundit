# ifoundit

A browser extension for Chrome, Edge, Firefox and other major browsers that finds **legal free copies** of paywalled papers when Unpaywall comes up empty.

Click the toolbar button on an article page. ifoundit reads the DOI from the page's citation metadata, then checks several open-access databases at the same time:

| Source | What it adds |
|---|---|
| OpenAlex | Every open copy it knows about: repositories, preprint servers, publisher OA |
| Europe PMC | Biomedical and life-science full text, including author manuscripts |
| Semantic Scholar | Open PDFs it has indexed |
| CORE | Full text from thousands of university repositories, matched by DOI and title |
| bioRxiv / medRxiv | The preprint of a paper that was later published in a journal |
| Zenodo | Author uploads, matched by exact title and a shared author |
| arXiv | Preprints, matched by exact title and a shared author |
| Unpaywall | Optional, once you add an email in Settings |

It shows every copy it found, PDFs first, and tells you which sources had nothing and which could not be reached.

If there is no free copy, it offers:

- **Open through my library**, **Find it at my library** and **Request through interlibrary loan**, once you add your library's addresses in Settings. The loan link opens your library's request form with the article details already filled in. At most universities that's free and takes a day or two.
- Google Scholar, Internet Archive Scholar and CORE searches for the title
- **A ready-to-send email asking the author for a copy.** If the page lists the corresponding author's address, it's filled in. Authors are allowed to share their own work, and most are happy to.

You can also paste any DOI or article link into the box.

**Optional toolbar badge.** Turn it on in Settings, and the icon shows how many free copies exist as soon as you open an article, before you click.

## What it does not do

It doesn't bypass logins, use Sci-Hub or LibGen, or scrape publisher sites. Those domains are blocked even if a source lists them.

## Install

ifoundit isn't in the browser stores yet, so you load it yourself. It takes about a minute.

**First, get the files.** On this repo's GitHub page, click **Code → Download ZIP**, then unzip it. Keep the unzipped folder somewhere permanent, like Documents. Chrome-based browsers load the extension from that folder, so if you delete or move it, the extension stops working.

### Google Chrome

1. Go to `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder (the one with `manifest.json` in it).
4. Click the puzzle-piece icon in the toolbar and pin **ifoundit**.

### Microsoft Edge

1. Go to `edge://extensions`.
2. Turn on **Developer mode** (left sidebar, or bottom left).
3. Click **Load unpacked** and choose the unzipped folder.
4. Click the puzzle-piece icon and select the eye icon next to ifoundit to show it in the toolbar.

### Brave, Vivaldi, Arc and other Chromium browsers

Same as Chrome. Go to `brave://extensions` or `vivaldi://extensions`, turn on **Developer mode** and click **Load unpacked**. In Arc, use **Extensions → Manage Extensions** to reach the same page.

### Opera

1. Go to `opera://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder.

### Firefox

Firefox 140 or newer.

1. Go to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and choose the `manifest.json` file inside the folder.
3. Click the puzzle-piece icon and pin ifoundit.

Firefox removes temporary add-ons when it closes, so you'll have to load it again next time. To keep it permanently, the extension has to be signed by Mozilla. Uploading it to [addons.mozilla.org](https://addons.mozilla.org/developers/) as "unlisted" gets you a signed `.xpi` file that installs for good, and that's free.

### Safari

Not supported yet. Safari extensions have to be wrapped in a Mac app with Xcode (`xcrun safari-web-extension-converter`). Help is welcome.

### Updating

Download the new ZIP and replace the folder's contents. Then open your browser's extensions page and click the reload icon on ifoundit. In Firefox, load it again.

## Settings

All optional, stored in your browser's sync storage:

- **Email for Unpaywall.** Unpaywall's API asks for one.
- **OpenAlex API key.** It's free, and without one you only get a few lookups a day.
- **CORE API key.** It's free, and without one the daily limit is very low.
- **Library proxy prefix.** For example `https://login.proxy.example.edu/login?url=`.
- **Link resolver (OpenURL) address.** Your library's "Find It" or "Get It" service. Google Scholar shows it under Settings → Library links, or ask a librarian.
- **Interlibrary loan OpenURL address.** For ILLiad, usually `https://yourlibrary.illiad.oclc.org/illiad/illiad.dll/OpenURL`.
- **Toolbar badge**, off by default. See Privacy.
- **Your name**, to sign the email to the author.
- Turn individual sources on or off.

## Privacy

By default, nothing happens until you click the button. Then the paper's DOI and title are sent to the sources above, and nothing else is sent. There are no analytics. The extension can only read the tab you clicked it on (`activeTab`), and only the citation `<meta>` tags on that page.

If you turn on the **toolbar badge**, the browser asks you to let ifoundit read all websites. It then checks each page you open for citation tags. On article pages only, it sends that article's DOI to Unpaywall, OpenAlex and Europe PMC. Results are kept in memory for the session so the same paper isn't looked up twice. Turning the badge off removes the permission.

## Tests

Serve the folder and open `tests/tests.html`, for example:

```
python -m http.server 8765
```

then go to `http://localhost:8765/tests/tests.html`. You can also open `http://localhost:8765/popup.html?doi=10.1371/journal.pone.0000308` to try the popup against the live APIs. On a normal page, some sources (arXiv, CORE, bioRxiv, sometimes Semantic Scholar) are blocked by CORS. Inside the extension they work.

## Ideas

- Detect DOIs inside the built-in PDF viewer
- A list of universities so library addresses fill in automatically
- Safari support

## License

MIT
