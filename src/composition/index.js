/**
 * HyperFrames-style HTML composition parsing and linting.
 *
 * A composition is an ordinary HTML file with data attributes placing
 * clips on tracks — no build step, plays as-is. Godly Frames can parse
 * the composition manifest and lint it for determinism violations before
 * a headless capture, so the same "same input, same frames, same output"
 * contract covers DOM/HTML compositions as well as 3D scenes.
 *
 * Manifest extraction and lint both work without a DOM dependency:
 * a strict attribute scanner is enough for the documented composition
 * schema, and it keeps the CLI usable in any environment.
 */

const ATTR_RE = /([a-zA-Z_:][-\w:.]*)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** Parse attributes out of a single HTML tag string. */
export function parseTagAttributes(tag) {
  const attrs = {};
  const inner = tag.replace(/^<[a-zA-Z][^>\s]*/, '').replace(/>?\s*$/, '');
  for (const match of inner.matchAll(ATTR_RE)) {
    const name = match[1].toLowerCase();
    if (name === tag.replace(/^<([a-zA-Z][^>\s]*).*/i, '$1').toLowerCase()) continue;
    const value = match[3] ?? match[4] ?? match[5] ?? true;
    if (attrs[name] === undefined) attrs[name] = value;
  }
  return attrs;
}

function numberOf(attrs, name) {
  const v = attrs[name];
  if (v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Extract the composition manifest from an HTML document.
 * @param {string} html the full document text
 * @returns {object} manifest { compositionId, width, height, fps, clips[], timelines[], media[] }
 */
export function parseComposition(html) {
  const manifest = { compositionId: null, width: null, height: null, fps: null, clips: [], timelines: [], media: [] };
  const tags = html.match(/<[^>]+>/g) || [];
  for (const tag of tags) {
    const attrs = parseTagAttributes(tag);
    if (attrs['data-composition-id'] !== undefined) {
      manifest.compositionId = attrs['data-composition-id'];
      manifest.width = numberOf(attrs, 'data-width');
      manifest.height = numberOf(attrs, 'data-height');
      manifest.fps = numberOf(attrs, 'data-fps');
    }
    if (attrs['data-start'] !== undefined) {
      const isMedia = /^(audio|video|source)$/.test(tag.match(/^<([a-zA-Z]+)/)?.[1] || '');
      const clip = {
        tag: tag.match(/^<([a-zA-Z]+)/)?.[1]?.toLowerCase() || 'div',
        start: numberOf(attrs, 'data-start'),
        duration: numberOf(attrs, 'data-duration'),
        trackIndex: numberOf(attrs, 'data-track-index') ?? 0,
        volume: numberOf(attrs, 'data-volume'),
        id: attrs.id || null,
      };
      if (isMedia) manifest.media.push(clip);
      manifest.clips.push(clip);
    }
  }
  if (/__timelines/.test(html)) manifest.timelines.push('__timelines');
  if (/__godlyTimelines/.test(html)) manifest.timelines.push('__godlyTimelines');
  if (/window\.frame\s*\(/.test(html)) manifest.timelines.push('window.frame');
  manifest.clipCount = manifest.clips.length;
  return manifest;
}

// Lint rules: deterministic-render violations with machine-actionable fixes.
const RULES = [
  { code: 'GF-L001', severity: 'error', pattern: /\bMath\.random\s*\(/g,
    message: 'Unseeded randomness breaks determinism',
    fix: 'Use sampleRng(frame, streamId, i) or mulberry32(seed) from godly-frames/core' },
  { code: 'GF-L002', severity: 'error', pattern: /\bDate\.now\s*\(/g,
    message: 'Wall-clock read during render',
    fix: 'Derive time from the frame number: time = frame / fps' },
  { code: 'GF-L003', severity: 'warning', pattern: /\bnew\s+Date\s*\(/g,
    message: 'Date construction may read wall-clock time',
    fix: 'Parse a fixed literal (new Date("2027-01-01T00:00:00Z")) or compute from frame time' },
  { code: 'GF-L004', severity: 'error', pattern: /\bperformance\.now\s*\(/g,
    message: 'Animation timing must come from the frame number, not the render clock',
    fix: 'Seek animations to frame/fps; never interpolate using performance.now()' },
  { code: 'GF-L005', severity: 'error', pattern: /\b(fetch\s*\(|XMLHttpRequest\s*\()/g,
    message: 'Network I/O during render is non-deterministic',
    fix: 'Load assets before the render loop or serve them from the composition directory' },
  { code: 'GF-L006', severity: 'error', pattern: /\.(play|autoplay)\s*\(\s*\)/g,
    message: 'Media must be seeked, not played: playback position is wall-clock dependent',
    fix: 'Set currentTime = frame / fps inside the frame function' },
  { code: 'GF-L007', severity: 'warning', pattern: /\bsetInterval\s*\(/g,
    message: 'Interval-driven animation is nondeterministic under frame seeking',
    fix: 'Drive animation from the frame function or a paused timeline adapter' },
  { code: 'GF-L008', severity: 'error', pattern: /\blocalStorage\b|\bsessionStorage\b/g,
    message: 'Storage reads depend on machine state',
    fix: 'Inline the values or load them via composition variables' },
];

function lineOf(html, index) {
  let line = 1;
  for (let i = 0; i < index && i < html.length; i++) if (html[i] === '\n') line += 1;
  return line;
}

/** Strip HTML comments so example code inside them is not linted. */
function stripComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, match => match.replace(/[^\n]/g, ' '));
}

/**
 * Lint an HTML composition for determinism violations and missing
 * composition metadata. Returns {severity, code, path, message,
 * suggested_fix} issues — the same shape as scene validation.
 */
export function lintComposition(html) {
  const issues = [];
  const scannable = stripComments(html);
  for (const rule of RULES) {
    for (const match of scannable.matchAll(rule.pattern)) {
      issues.push({
        severity: rule.severity,
        code: rule.code,
        path: `line ${lineOf(html, match.index)}`,
        message: rule.message,
        suggested_fix: rule.fix,
      });
    }
  }
  const manifest = parseComposition(scannable);
  if (!manifest.compositionId) {
    issues.push({
      severity: 'error', code: 'GF-L100', path: 'root element',
      message: 'No data-composition-id attribute found',
      suggested_fix: 'Add data-composition-id="main" to the stage element',
    });
  } else {
    if (!manifest.width || !manifest.height) {
      issues.push({
        severity: 'error', code: 'GF-L101', path: 'composition',
        message: 'Composition is missing data-width/data-height',
        suggested_fix: 'Add data-width="1920" data-height="1080" next to data-composition-id',
      });
    }
    if (!manifest.fps) {
      issues.push({
        severity: 'warning', code: 'GF-L102', path: 'composition',
        message: 'No data-fps declared; capture will default to 30',
        suggested_fix: 'Add data-fps="30" to the composition root',
      });
    }
    manifest.clips.forEach((clip, i) => {
      if (clip.duration === undefined) {
        issues.push({
          severity: 'warning', code: 'GF-L103', path: `clip[${i}]`,
          message: `Clip "${clip.id ?? clip.tag}" has data-start but no data-duration`,
          suggested_fix: 'Add data-duration="2" so the clip has explicit in/out points',
        });
      }
    });
  }
  return { issues, manifest };
}
