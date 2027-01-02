#!/usr/bin/env node
/**
 * Compose the repository's presentation posters from path-traced panels.
 *
 * Prerequisites (all deterministic, zero required dependencies):
 *
 *   node scripts/render-showcase.mjs --start 0 --end 72  --width 960 --height 540 --samples 8 --out out/showcase
 *   node scripts/render-showcase.mjs --start 72 --end 144 --width 960 --height 540 --samples 8 --out out/showcase
 *   node scripts/scale-frames.mjs out/showcase out/showcase-640 --width 640 --height 360
 *   node src/cli/godly.mjs video out/showcase-640 --fps 24 --format gif --out docs/assets/godly-frames-readme-preview.gif
 *   node src/cli/godly.mjs video out/showcase-640 --fps 24 --format mp4 --out docs/assets/godly-frames-readme-preview.mp4
 *   node scripts/render-frame.mjs examples/showcase.mjs --width 1280 --height 720 --samples 16 --frame 36 --time 1.5 --out out/cover-hero.png
 *   node scripts/render-frame.mjs examples/portrait.mjs --width 960 --height 540 --samples 24 --frame 0 --out out/portrait-960.png
 *   node scripts/render-frame.mjs examples/motion-graphic.mjs --width 960 --height 540 --samples 16 --frame 12 --time 0.5 --out out/motion-still.png
 *   node scripts/build-presentation.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const W = 1280, H = 720;

function compose(out, panels, bg = '0,3,9') {
  const args = [
    'scripts/compose-poster.mjs', 'poster',
    '--width', String(W), '--height', String(H), '--bg', bg, '--out', out,
  ];
  for (const p of panels) args.push('--panel', p);
  execFileSync(process.execPath, args, { stdio: 'inherit' });
}

function requireFile(p) {
  if (!existsSync(p)) throw new Error(`missing path-traced panel: ${p} (see the header of this script)`);
}

requireFile('out/cover-hero.png');
requireFile('out/portrait-960.png');
requireFile('out/motion-still.png');
requireFile('out/showcase/frame-00036.png');

// Cover: full-bleed path-traced showcase with a quiet lower band for the title.
compose('docs/assets/godly-frames-cover.png', [
  'hero:out/cover-hero.png:0:0:1280:720',
  'topshade:band:0:0:1280:170|alpha=0.45',
  'bottomshade:band:0:555:1280:165|alpha=0.62',
  'title:text:GODLY FRAMES:56:44:0:0|fontScale=7|fg=238,242,255',
  'subtitle:text:CPU PATH TRACER  /  DETERMINISTIC FRAMES:58:108:0:0|fontScale=3|fg=165,190,240',
  'tagline:text:SAME FRAME NUMBER  SAME IMAGE:56:596:0:0|fontScale=3|fg=235,240,252',
  'tagline2:text:ZERO GPU  ZERO WALL CLOCK RANDOMNESS  ZERO REQUIRED DEPENDENCIES:56:642:0:0|fontScale=2|fg=168,185,220',
]);

// Workflow: the actual render pipeline illustrated by three path-traced stills.
compose('docs/assets/godly-frames-workflow.png', [
  'heading:text:GODLY FRAMES  PATH TRACED PIPELINE:40:28:0:0|fontScale=4|fg=236,241,255',
  'steps:text:SCENE MODULE > BVH > MONTE CARLO > AGX > PNG GIF MP4:40:76:0:0|fontScale=2|fg=150,178,235',
  'showcase:out/showcase/frame-00036.png:40:116:760:428|frame=true|frameWidth=2|frameColor=96,122,190',
  'portrait:out/portrait-960.png:824:116:416:234|frame=true|frameWidth=2|frameColor=96,122,190',
  'motion:out/motion-still.png:824:368:416:234|frame=true|frameWidth=2|frameColor=96,122,190',
  'cap1:band:40:504:760:40|alpha=0.62',
  'cap1t:text:SHOWCASE  GOLD GLASS AREA LIGHTS ORBIT:56:515:0:0|fontScale=2|fg=225,232,248',
  'cap2:band:824:310:416:40|alpha=0.62',
  'cap2t:text:PORTRAIT  PROCEDURAL SKIN:838:321:0:0|fontScale=2|fg=225,232,248',
  'cap3:band:824:562:416:40|alpha=0.62',
  'cap3t:text:MOTION  FIVE ORBS:838:573:0:0|fontScale=2|fg=225,232,248',
  'footer:band:0:632:1280:88|alpha=0.75',
  'footert:text:DETERMINISTIC CPU RENDERING  SAME FRAME NUMBER PRODUCES THE SAME IMAGE:40:660:0:0|fontScale=2|fg=185,204,240',
]);
