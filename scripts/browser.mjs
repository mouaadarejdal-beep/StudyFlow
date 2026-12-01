// Use the user's installed Chromium browser and a temporary profile.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function withBrowser(origin, run) {
  const dir = await mkdtemp(join(tmpdir(), 'studyflow-browser-'));
  const chrome = spawn(process.env.CHROME_BIN || 'google-chrome', [
    '--headless',
    '--disable-gpu',
    '--disable-background-networking',
    '--disable-sync',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1',
    '--user-data-dir=' + dir,
    'about:blank'
  ], { stdio: 'ignore' });
  let launchError;
  chrome.on('error', e => { launchError = e; });
  const delay = ms => new Promise(r => setTimeout(r, ms));

  async function until(fn, msg) {
    let last;
    for (let i = 0; i < 120; i++) {
      if (launchError)
        throw launchError;
      try {
        const r = await fn();
        if (r)
          return r;
      }
      catch (e) {
        last = e;
      }
      await delay(150);
    }
    throw Error(msg + ' ' + (last || ''));
  }
  let ws;
  try {
    const port = await until(async () => (await readFile(join(dir, 'DevToolsActivePort'), 'utf8')).split('\n')[0], 'Chrome did not start');
    const page = (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(p => p.type === 'page');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    let seq = 0;
    const calls = new Map();
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (calls.has(m.id)) {
        const cb = calls.get(m.id);
        calls.delete(m.id);
        cb(m);
      }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      calls.set(id, m => m.error ? reject(Error(m.error.message)) : resolve(m.result));
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails)
        throw Error(r.exceptionDetails.exception?.description);
      return r.result.value;
    };
    const click = async (label, area = 'document') => until(() => evaluate(`(()=>{const root=${area};const b=[...(root?.querySelectorAll('button')||[])].find(b=>b.textContent.trim()===${JSON.stringify(label)}||b.title===${JSON.stringify(label)});if(!b)return false;b.click();return true})()`), 'Missing button ' + label);
    const viewport = async (width, height) => {
      await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor:1, mobile:false});
      await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    };
    const captureDir = process.env.STUDYFLOW_STYLE_CAPTURE;
    const capture = async name => {
      if (!captureDir) return;
      await mkdir(captureDir, {recursive:true});
      const image = await send('Page.captureScreenshot', {format:'png'});
      await writeFile(join(captureDir, name + '.png'), Buffer.from(image.data, 'base64'));
    };
    await run({send, evaluate, click, viewport, capture, until, delay});

  }
  finally {
    ws?.close();
    chrome.kill();
    if (chrome.exitCode === null && !launchError)
      await Promise.race([new Promise(r => chrome.once('exit', r)), delay(2500)]);
    await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
  }
}
