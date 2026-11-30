import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';

const output = process.argv[2];
const dist = resolve('web/dist');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const file = resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(dist + sep)) return res.writeHead(403).end();
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Content-Security-Policy': "connect-src 'self'" }).end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + server.address().port;
const profile = await mkdtemp(join(tmpdir(), 'docepreco-calc-qa-'));
const browser = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless', '--disable-gpu', '--disable-background-networking', '--no-first-run',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let socket;
try {
  const port = await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error('Chrome local não respondeu')), 12000);
    browser.on('error', fail);
    browser.stderr.on('data', data => {
      const match = String(data).match(/ws:\/\/127\.0\.0\.1:(\d+)\/devtools\/browser/);
      if (match) { clearTimeout(timer); done(match[1]); }
    });
  });
  const [tab] = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    socket.addEventListener('open', done, { once: true });
    socket.addEventListener('error', fail, { once: true });
  });
  let serial = 0;
  const cdp = (method, params = {}) => new Promise((done, fail) => {
    const id = ++serial;
    function receive({ data }) {
      const reply = JSON.parse(data);
      if (reply.id !== id) return;
      socket.removeEventListener('message', receive);
      if (reply.error) fail(new Error(reply.error.message));
      else done(reply.result);
    }
    socket.addEventListener('message', receive);
    socket.send(JSON.stringify({ id, method, params }));
  });
  async function js(expression) {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  const run = fn => js('(' + fn.toString() + ')()');
  const nextInput = async (index, value) => {
    await js('(' + function (position, text) {
      const input = document.querySelectorAll('#calculadora input')[position];
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }.toString() + ')(' + index + ',' + JSON.stringify(value) + ')');
    await wait(30);
  };
  const live = () => run(() => document.querySelector('#calculadora [aria-live]').textContent.replace(/\s+/g, ' '));
  const expectValues = async (...values) => {
    const result = await live();
    assert.ok(values.every(value => result.includes(value)), result);
  };
  await cdp('Network.enable');
  await cdp('Network.setBypassServiceWorker', { bypass: true });
  await mkdir(output, { recursive: true });
  for (const [width, height, file] of [[1440,900,'desktop.png'],[1024,768],[768,1024],[390,844,'celular.png'],[320,640]]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, mobile: width < 640, deviceScaleFactor: 1 });
    await cdp('Page.navigate', { url: base + '/?width=' + width });
    let layout;
    for (let attempt = 0; attempt < 100; attempt++) {
      layout = await run(() => {
        const calc = document.querySelector('#calculadora');
        if (!calc || document.fonts.status !== 'loaded') return null;
        const header = document.querySelector('header');
          const logo = header.querySelector('img');
          if (!logo.complete || !logo.naturalWidth) return null;
        const visibleNav = [...header.querySelectorAll('a')].filter(a => a.getClientRects().length);
        return {
          sideBySide: calc.getBoundingClientRect().left >= document.querySelector('#inicio > div').getBoundingClientRect().right,
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth || calc.scrollWidth > calc.clientWidth,
          linksFit: visibleNav.every(a => a.getBoundingClientRect().right <= document.documentElement.clientWidth),
          visibleNav: visibleNav.map(a => a.getAttribute('href')),
          inputs: [...calc.querySelectorAll('input')].map(i => i.getAttribute('inputmode')),
        };
      });
      if (layout) break;
      await wait(45);
    }
    assert.ok(layout && !layout.overflow && layout.linksFit, JSON.stringify({ width, layout }));
    assert.equal(layout.sideBySide, width >= 1024);
    assert.deepEqual(layout.inputs, ['decimal', 'numeric', 'decimal']);
    await expectValues('R$ 3,00', 'R$ 2,00', '33,33%');
    if (file) {
      const shot = await cdp('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(output, file), Buffer.from(shot.data, 'base64'));
    }
    if (width >= 1024) assert.ok(layout.visibleNav.includes('#calculadora'));
    else {
      await run(() => document.querySelector('header button').click());
      await wait(80);
      await run(() => document.querySelector('#landing-mobile-menu a[href="#calculadora"]').click());
      assert.equal(await js('location.hash'), '#calculadora');
    }
    console.log(width + ' × ' + height + ': layout e referência inicial corretos.');
  }

  await nextInput(0, '1.234,50');
  await nextInput(1, '10');
  await nextInput(2, '20');
  await expectValues('R$ 148,14', 'R$ 123,45', '16,67%');
  await nextInput(0, '0.10');
  await nextInput(1, '3');
  await nextInput(2, '0');
  await expectValues('R$ 0,04', 'R$ 0,03');
  for (const [index, bad, corrected] of [[0, '', '48,00'],[0,'abc','48,00'],[1,'0','24'],[1,'1,5','24'],[2,'-1','50']]) {
    await nextInput(index, bad);
    await expectValues('Confira os campos');
    assert.equal(await js('document.querySelectorAll("#calculadora input")[' + index + '].getAttribute("aria-invalid")'), 'true');
    await nextInput(index, corrected);
    assert.doesNotMatch(await live(), /Confira os campos/);
  }
  await expectValues('R$ 3,00', 'R$ 2,00', '33,33%');
  console.log('Cálculo em tempo real, números locais, arredondamento, erros e recuperação conferidos.');
} finally {
  socket?.close();
  browser.kill();
  server.close();
}
