#!/usr/bin/env node

// Leave nested elements for an overlay outside the page, come back, and check
// that Chrome's fresh native enter events never reach the page.
// CHROME_BIN can point to another Chromium-based browser.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const source = readFileSync(new URL('../v3/data/inject/main.js', import.meta.url), 'utf8');
const profile = mkdtempSync(join(tmpdir(), 'always-active-overlay-'));
const chrome = spawn(process.env.CHROME_BIN ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'
], {stdio: 'ignore'});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const html = `<style>body{margin:0}div{position:absolute;inset:40px 0 40px 40px}</style>
  <div id="A" style="background:#cfc"><div id="B" style="background:#ecf"><div id="C" style="background:#cff"></div></div></div>`;
let ws;

try {
  let port;
  for (let i = 0; i < 100 && !port; i += 1) {
    try {
      port = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
    }
    catch (error) {
      await sleep(50);
    }
  }
  assert.ok(port, 'Chrome did not open DevTools');
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, {once: true});
    ws.addEventListener('error', reject, {once: true});
  });
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', ({data}) => {
    const response = JSON.parse(data);
    pending.get(response.id)?.(response);
    pending.delete(response.id);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, r => r.error ? reject(Error(r.error.message)) : resolve(r.result));
    ws.send(JSON.stringify({id, method, params}));
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', {expression, returnByValue: true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description);
    return result.result.value;
  };
  const move = (x, y) => send('Input.dispatchMouseEvent', {type: 'mouseMoved', x, y});
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: 500, height: 400, deviceScaleFactor: 1, mobile: false});

  const run = async ({mouseout = 'true', back, y = 200, random, gap = 60, after = [], exits = 1}) => {
    await send('Page.navigate', {url: 'data:text/html,' + encodeURIComponent(html + `<!--${Math.random()}-->`)});
    await sleep(150);
    await evaluate(source);
    await evaluate(`(() => {
      Object.assign(document.getElementById('lwys-ctv-port').dataset, {
        enabled: 'true', blur: 'true', focus: 'true', mouseleave: 'true', mouseout: '${mouseout}',
        mouseHumanize: '${random === undefined ? 0 : 100}', mouseInterpolation: '0.35', mouseStartSmoothness: '0.3', mouseStopSmoothness: '0.3'
      });
      if (${random !== undefined}) Math.random = () => ${random};
      window.log = [];
      for (const element of document.querySelectorAll('div')) {
        for (const type of ['mouseenter', 'mouseleave', 'pointerenter', 'pointerleave',
          'mouseover', 'mouseout', 'mousemove']) {
          element.addEventListener(type, e => {
            if (e.target === element) log.push([type, element.id, e.isTrusted]);
          });
        }
      }
    })()`);
    await move(400, y);
    await move(410, y);
    await evaluate('log.length = 0');
    for (let i = 0; i < exits; i += 1) {
      await move(520, y);
      await sleep(gap);
      await move(...back);
    }
    for (const point of after) await move(...point);
    await sleep(1500);
    await move(back[0] + 2, back[1]);
    return evaluate('log');
  };
  const crossings = (log, types) => log.filter(([type]) => types.includes(type))
    .map(([type, element]) => `${type}:${element}`);
  const enterLeave = ['mouseenter', 'mouseleave', 'pointerenter', 'pointerleave'];
  const everything = [...enterLeave, 'mouseover', 'mouseout'];

  const failures = [];
  const check = (name, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${ok ? '' : ` got ${JSON.stringify(actual)}`}`);
    if (!ok) failures.push(name);
  };
  for (const [label, back] of [['near', [420, 205]], ['far', [250, 200]]]) {
    const smooth = await run({back});
    check(`${label} return to the same element only moves`, crossings(smooth, everything), []);
    assert.ok(smooth.some(([type]) => type === 'mousemove'), 'Moves must still reach the page');
    const plain = await run({back, mouseout: 'false'});
    check(`${label} return without mouseout blocking has no enter or leave`, crossings(plain, enterLeave), []);
    assert.ok(plain.some(([type]) => type === 'mousemove'), 'Moves must still reach the page');
  }
  // Humanized paths bend to a random side; along an edge that must not leave the element.
  for (const [edge, y] of [['top', 122], ['bottom', 278]]) {
    for (const random of [0.49, 0.99]) {
      const log = await run({back: [250, y], y, random});
      check(`humanized return along the ${edge} edge (random ${random})`, crossings(log, everything), []);
      assert.ok(log.some(([type]) => type === 'mousemove'), 'Moves must still reach the page');
    }
  }
  check('leaving again while smoothing is still running',
    crossings(await run({back: [250, 200], exits: 3, gap: 400}), everything), []);
  check('crossing an element edge while smoothing is reported once',
    crossings(await run({back: [250, 200], after: [[100, 200], [60, 200]]}), ['mouseleave', 'mouseenter']),
    ['mouseleave:C', 'mouseleave:B']);
  assert.deepEqual(failures, []);
}
finally {
  ws?.close();
  const exited = new Promise(resolve => chrome.once('exit', resolve));
  chrome.kill();
  await Promise.race([exited, sleep(2000)]);
  rmSync(profile, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
}
