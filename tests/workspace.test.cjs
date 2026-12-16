const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');

// CHROMIUM=/path/to/chrome-headless-shell node --test tests/workspace.test.cjs
test('workspace validates, retains and commits selected files together', {
  skip: !process.env.CHROMIUM && 'Set CHROMIUM to run the browser test'
}, t => {
  const root = path.resolve(__dirname, '..');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'skv-workspace-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'index.html');
  const script = fs.readFileSync(path.join(__dirname, 'workspace.browser.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
    .replace('<head>', `<head><base href="${pathToFileURL(root)}/">
      <meta http-equiv="Content-Security-Policy" content="connect-src 'none'; img-src file: data: blob:">`)
    .replace('<script src="auth.js"></script>', '<script>document.documentElement.classList.remove("auth-pending")</script>')
    .replace('</body>', `<script>${script}</script></body>`);
  fs.writeFileSync(file, html);
  for (const width of [320, 1280]) {
    const output = execFileSync(process.env.CHROMIUM, [
      '--headless', '--virtual-time-budget=3000', '--dump-dom', '--window-size=' + width + ',800',
      pathToFileURL(file).href
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 });
    assert.ok(output.includes('<body>RESULT PASS</body>'), output.split('<body>').pop().slice(0, 500));
  }
});
