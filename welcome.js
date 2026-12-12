const ext = globalThis.browser ?? globalThis.chrome;

// Inside the extension, open settings the browser's way (it may show them in their own tab).
document.getElementById('go-settings').addEventListener('click', (e) => {
  if (!ext?.runtime?.openOptionsPage) return;
  e.preventDefault();
  ext.runtime.openOptionsPage();
});

// The library guide link keeps its #library-help, so the settings page opens with the guide expanded.
