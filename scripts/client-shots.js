'use strict';
/*
 * Screenshots framed for showing someone who is deciding whether to use this.
 *
 * Different job from `--shots`, which dumps every screen full-height so a UI
 * regression can be eyeballed. These are 16:9 viewport captures, wide enough
 * that the report tables are not clipped, scrolled to the part of each screen
 * that carries the point, with a few sign-offs filled in so the report looks
 * like something in use rather than something freshly generated.
 *
 *   electron scripts/client-shots.js [outDir]
 */

const path = require('path');
const fs = require('fs');

/*
 * Run inside the real app rather than as a window of its own: the session,
 * the file loading and the exports all live in the main process, so a bare
 * BrowserWindow with the preload attached has a `window.ender` whose every
 * call goes nowhere.
 *
 *   electron . --client-shots [outDir]
 */
const OUT = path.resolve(process.argv[2] && process.argv[2][0] !== '-'
  ? process.argv[2]
  : path.join(__dirname, '..', 'tmp', 'client-shots'));

/* Wide enough that the report's sign-off columns are not cut off: at 1440 the
 * test matrix overflows and the right-hand columns are lost. */
const W = 1920;
const H = 1080;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/*
 * Each shot names the route, what it is meant to show, and where to scroll.
 * `anchor` is a selector scrolled to the top of the view; `offset` nudges up
 * so a heading is not jammed against the top edge.
 */
const SHOTS = [
  {
    file: '1-settings-both-ends',
    route: 'settings',
    why: 'Reads the real export from each end and cross-checks them against each other'
  },
  {
    file: '2-distance-21',
    route: 'distance',
    why: 'Mho characteristic, every fault loop, test points you can drag'
  },
  {
    file: '3-differential-87l',
    route: 'differential',
    why: 'Alpha plane built from the relay\'s own 87LR and 87LANG'
  },
  {
    file: '4-report-matrix',
    route: 'report',
    why: 'The deliverable: every test point, expected result, and a sign-off per station'
  },
  {
    file: '5-calculation-record',
    route: 'findings',
    anchor: '[data-sec="C"], #secC, h3',
    anchorText: 'Test point derivations',
    why: 'Every number traced back to the setting it came from, with a self check'
  }
];

async function capture(win) {
  fs.mkdirSync(OUT, { recursive: true });

  win.setContentSize(W, H);
  await wait(400);

  // Drive the UI rather than the session directly, so what is captured is
  // what a person would actually have in front of them.
  await win.webContents.executeJavaScript(
    'document.querySelector(\'[data-act="demo"]\').click(), 1'
  );
  const ready = await win.webContents.executeJavaScript(
    'new Promise(function (resolve) {' +
    '  var t0 = Date.now();' +
    '  (function tick() {' +
    '    var link = document.querySelector(\'[data-route="report"]\');' +
    '    if (link && !link.classList.contains("disabled")) return resolve(true);' +
    '    if (Date.now() - t0 > 10000) return resolve(false);' +
    '    setTimeout(tick, 80);' +
    '  })();' +
    '})'
  );
  if (!ready) throw new Error('the demo line never finished loading');

  /*
   * A handful of sign-offs, so the report reads as a job in progress. Left
   * deliberately incomplete: a screenshot showing every row signed would be
   * claiming a finished test that nobody ran.
   */
  await win.webContents.executeJavaScript(
    '(async function () {' +
    '  var plan = await window.ender.plan.build();' +
    '  var picks = ["PASS", "PASS", "PASS", "NOOP", "PASS", "PASS", "RETEST", "PASS"];' +
    '  for (var i = 0; i < picks.length; i += 1) {' +
    '    var key = plan.distance[i].lockKey;' +
    '    await window.ender.session.setSignoff("L|" + key, picks[i]);' +
    '    await window.ender.session.setSignoff("R|" + key, picks[i] === "RETEST" ? "NO TEST" : picks[i]);' +
    '  }' +
    '  await window.ender.session.setReportTitle("Line 1 \\u2014 commissioning, Bay 3");' +
    '  return 1;' +
    '})()'
  );

  /*
   * The views render from a cached copy of the session, so the sign-offs just
   * written in the main process are not on screen yet. A reload is the
   * simplest way to pick them up and costs nothing: the session itself lives
   * in main and survives it.
   */
  win.webContents.reload();
  await wait(1500);
  const back = await win.webContents.executeJavaScript(
    'new Promise(function (resolve) {' +
    '  var t0 = Date.now();' +
    '  (function tick() {' +
    '    var link = document.querySelector(\'[data-route="report"]\');' +
    '    if (link && !link.classList.contains("disabled")) return resolve(true);' +
    '    if (Date.now() - t0 > 10000) return resolve(false);' +
    '    setTimeout(tick, 80);' +
    '  })();' +
    '})'
  );
  if (!back) throw new Error('the session did not survive the reload');

  for (const shot of SHOTS) {
    await win.webContents.executeJavaScript(
      'document.querySelector(\'[data-route="' + shot.route + '"]\').click(), 1'
    );
    await wait(1100);

    if (shot.anchorText) {
      // Scroll a named section to the top of the view. Matching on the
      // heading's text keeps this working if the markup around it changes.
      await win.webContents.executeJavaScript(
        '(function () {' +
        '  var want = ' + JSON.stringify(shot.anchorText) + ';' +
        '  var all = Array.prototype.slice.call(document.querySelectorAll("h2, h3, h4"));' +
        '  var el = all.filter(function (h) { return h.textContent.indexOf(want) >= 0; })[0];' +
        '  if (!el) return "no anchor";' +
        '  var main = document.querySelector("main");' +
        '  main.scrollTop = el.getBoundingClientRect().top + main.scrollTop - 70;' +
        '  return main.scrollTop;' +
        '})()'
      );
      await wait(500);
    }

    const img = await win.webContents.capturePage({ x: 0, y: 0, width: W, height: H });
    const file = path.join(OUT, shot.file + '.png');
    fs.writeFileSync(file, img.toPNG());
    console.log('  ' + path.basename(file) + '   ' + shot.why);
  }

  console.log('\n' + SHOTS.length + ' shots -> ' + OUT);
  return OUT;
}

module.exports = { capture, OUT };
