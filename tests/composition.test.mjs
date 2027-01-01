import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseComposition, parseTagAttributes, lintComposition } from '../src/composition/index.js';

const packageRoot = resolve(new URL('..', import.meta.url).pathname);
const composition = readFileSync(resolve(packageRoot, 'examples/composition.html'), 'utf8');

test('composition: manifest extraction from data attributes', () => {
  const manifest = parseComposition(composition);
  assert.equal(manifest.compositionId, 'godly-explainer');
  assert.equal(manifest.width, 480);
  assert.equal(manifest.height, 270);
  assert.equal(manifest.fps, 30);
  assert.equal(manifest.clipCount, 4);
  assert.ok(manifest.clips.every(c => c.start !== undefined));
  assert.ok(manifest.timelines.includes('__timelines'), 'paused timeline registry detected');
});

test('composition: attribute parser handles quoted, single-quoted and bare attributes', () => {
  const attrs = parseTagAttributes(`<div data-composition-id="a" data-width='720' data-fps=24 hidden>`);
  assert.equal(attrs['data-composition-id'], 'a');
  assert.equal(attrs['data-width'], '720');
  assert.equal(attrs['data-fps'], '24');
  assert.equal(attrs.hidden, true);
});

test('composition: the shipped example lints clean', () => {
  const { issues } = lintComposition(composition);
  const errors = issues.filter(i => i.severity === 'error');
  assert.deepEqual(errors, [], `unexpected lint errors: ${JSON.stringify(errors)}`);
});

test('composition: determinism violations are flagged with codes, lines and fixes', () => {
  const dirty = `<!doctype html>
<html data-composition-id="bad" data-width="320" data-height="180">
<body>
  <script>
    const jitter = Math.random();
    const now = Date.now();
    const t = performance.now();
    fetch('/api/asset').then(r => r.json());
    videoEl.play();
    setInterval(tick, 16);
    const saved = localStorage.getItem('seed');
  </script>
</body>
</html>`;
  const { issues } = lintComposition(dirty);
  const codes = issues.map(i => i.code);
  for (const code of ['GF-L001', 'GF-L002', 'GF-L004', 'GF-L005', 'GF-L006', 'GF-L007', 'GF-L008']) {
    assert.ok(codes.includes(code), `missing lint code ${code}`);
  }
  const mathRandom = issues.find(i => i.code === 'GF-L001');
  assert.match(mathRandom.path, /line 5/);
  assert.match(mathRandom.suggested_fix, /sampleRng/);
  // Every issue is machine-actionable: code, path, message, fix.
  for (const issue of issues) {
    assert.ok(issue.code && issue.path && issue.message && issue.suggested_fix);
  }
});

test('composition: comments are ignored by the linter', () => {
  const commented = `<!-- Math.random() in docs is fine --><div data-composition-id="ok" data-width="1" data-height="1"></div>`;
  const { issues } = lintComposition(commented);
  assert.deepEqual(issues.filter(i => i.code === 'GF-L001'), []);
});

test('composition: missing metadata is reported with fixes', () => {
  const { issues } = lintComposition('<div>no composition here</div>');
  assert.ok(issues.some(i => i.code === 'GF-L100'));
  const partial = lintComposition('<html data-composition-id="x"><body></body></html>');
  assert.ok(partial.issues.some(i => i.code === 'GF-L101'), 'missing size');
  assert.ok(partial.issues.some(i => i.code === 'GF-L102'), 'missing fps');
});
