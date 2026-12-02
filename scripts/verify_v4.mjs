import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withBrowser } from './browser.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const temp = await mkdtemp(join(tmpdir(), 'studyflow-v4-'));
const course = join(temp, 'Algorithms'), second = join(temp, 'Statistics');
const frontend = process.env.STUDYFLOW_VERIFY_FRONTEND_PORT || '5184';
const backend = process.env.STUDYFLOW_VERIFY_BACKEND_PORT || '8784';
const origin = 'http://127.0.0.1:' + frontend;
const env = { ...process.env, STUDYFLOW_DB: join(temp, 'absent.db'), STUDYFLOW_V2_DB: join(temp, 'v2.db'),
  STUDYFLOW_V3_DB: join(temp, 'v3.db'), STUDYFLOW_FRONTEND_PORT: frontend, STUDYFLOW_BACKEND_PORT: backend };
delete env.STUDYFLOW_V4_DB;
let server;

async function request(path, method = 'GET', body) {
  const response = await fetch(origin + '/api' + path, {
    method, headers: { 'Content-Type': 'application/json', 'X-StudyFlow': 'local' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) assert.fail(await response.text());
  return response.json();
}

async function stop() {
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    server.kill('SIGTERM');
    await exited;
  }
}

async function start(version, until) {
  const runtime = version === 4 ? { ...env, STUDYFLOW_V4_DB: join(temp, 'v4.db') } : env;
  server = spawn(join(repo, 'launch_v' + version + '.sh'), { cwd: repo, env: runtime, stdio: 'inherit' });
  await until(() => request('/storage').then(data => data.version === version), 'Studio V' + version + ' did not start');
}

try {
  await mkdir(course);
  execFileSync(join(repo, '.venv-v2/bin/python'), ['-c', [
    'from pathlib import Path',
    'from sys import argv',
    'from tests_v2.test_subject_files import fixture_pdf',
    'Path(argv[1]).write_bytes(fixture_pdf())',
  ].join('\n'), join(course, 'Lecture.pdf')], { cwd: repo });
  const dataset = await open(join(course, 'Dataset.csv'), 'w');
  await dataset.write('distance,time\n' + '1,2\n'.repeat(250));
  await dataset.truncate(20 * 1024 * 1024);
  await dataset.close();

  await withBrowser(origin, async ({ send, evaluate, until, click, viewport }) => {
    await viewport(1366, 850);
    await send('Page.enable');
    const wait = (script, message) => until(() => evaluate(script), message);
    const canvas = "document.querySelector('.canvas')";
    const side = "document.querySelector('.side')";
    const dialog = "document.querySelector('.modal')";
    const visit = async suffix => {
      const url = origin + suffix;
      await send('Page.navigate', { url });
      await wait('location.href === ' + JSON.stringify(url) + ' && document.readyState === "complete"', 'Navigation did not settle');
    };
    const fill = (selector, value) => evaluate(`
      (() => {
        const element = document.querySelector(${JSON.stringify(selector)});
        const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, ${JSON.stringify(value)});
        element.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);
    const text = value => wait('document.querySelector(".canvas")?.innerText.includes(' + JSON.stringify(value) + ')', 'Missing canvas text: ' + value);
    const editor = value => wait('document.querySelector("textarea.editor")?.value.includes(' + JSON.stringify(value) + ')', 'Missing editor content: ' + value);
    const files = () => click('Subject files', side);
    const home = () => click('University subjects', side);
    const choose = name => click(name, canvas);
    const attach = async (label, path, submit) => {
      await click(label, canvas);
      await wait('!!document.querySelector(".modal input[name=path]")', 'Folder form missing');
      await fill('.modal input[name=path]', path);
      await click(submit, dialog);
      await text(path);
    };
    const region = () => wait('!!document.querySelector(".subject-region")', 'PDF region missing');

    await start(3, until);
    const { id: wid } = await request('/workspaces', 'POST', { name: 'Algorithms' });
    const base = '/workspaces/' + wid;
    const { id: nid } = await request(base + '/notes', 'POST', { title: 'V3 study note', body: 'V3 saved text' });
    const { id: task } = await request(base + '/tasks', 'POST', { title: 'Study trees', priority: 'High' });
    const notePath = base + '/notes/' + nid;
    const scope = (await request('/storage')).scope;
    const v3Draft = 'studyflow:v3:' + scope + ':draft' + notePath + '/verifier';
    const originalDraft = JSON.stringify({ ...await request(notePath), body: 'Recoverable V3 draft' });
    await visit('/?fixture=v3#w/' + wid + '/note/' + nid);
    await editor('V3 saved text');
    await evaluate('localStorage.setItem(' + JSON.stringify(v3Draft) + ',' + JSON.stringify(originalDraft) + ')');
    await stop();

    await start(4, until);
    await visit('/?fixture=v4');
    await text('University subjects');
    await choose('Algorithms');
    await files();
    await attach('Attach existing folder', course, 'Attach folder');
    await choose('Dataset.csv');
    await text('Showing a bounded preview');
    await text('distance');
    await files();
    await choose('Lecture.pdf');
    await click('Next page', canvas);
    await text('Printed label TD-8');
    await wait('document.querySelector(".subject-pdf img")?.naturalWidth > 0', 'PDF image did not render');
    const box = await evaluate('(()=>{const r=document.querySelector(".subject-pdf").getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()');
    const startPoint = { x: box.x + 35, y: box.y + 35 }, endPoint = { x: box.x + 220, y: box.y + 105 };
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...startPoint, button: 'left', buttons: 1, clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...endPoint, buttons: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...endPoint, button: 'left', clickCount: 1 });
    await region();
    const lecture = await until(async () => {
      const resume = await request(base + '/resume');
      return resume?.active.kind === 'file' && resume.files[resume.active.id]?.region ? resume.active.id : false;
    }, 'PDF resume region was not saved');
    await click('Create note from region', canvas);
    await editor('![PDF region]');
    await text('Open source page TD-8');
    await evaluate(`(async () => {
      const pixels = await (await fetch('/api${base}/disk/${lecture}/pages/2')).blob();
      const clipboard = new DataTransfer();
      clipboard.items.add(new File([pixels], 'pasted.png', { type: 'image/png' }));
      document.querySelector('textarea.editor').dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
    })()`);
    await editor('![Attached image]');
    await wait('document.querySelector(".editor-save")?.dataset.saved === "true"', 'Image note did not autosave');
    await click('Preview', canvas);
    await wait('[...document.querySelectorAll(".markdown img")].filter(img=>img.naturalWidth>0).length === 2', 'Scoped note images did not render');
    await click('Open source page TD-8', canvas);
    await region();
    await click('Rename or move file', canvas);
    await wait('!!document.querySelector(".modal input[name=path]")', 'Move form missing');
    await fill('.modal input[name=path]', 'Week 1.pdf');
    await click('Move file', dialog);
    await text('Week 1.pdf');

    await click('Notebook', side);
    await choose('V3 study note');
    await text('Recoverable drafts');
    await choose('V3 study note');
    await editor('Recoverable V3 draft');
    await click('Save draft', canvas);
    await until(async () => (await request(notePath)).body === 'Recoverable V3 draft', 'Restored draft did not save to disk');
    const realNote = join(course, (await request(notePath)).file_path);
    await writeFile(realNote, 'Edited by a local editor');
    await evaluate("window.dispatchEvent(new Event('focus'))");
    await editor('Edited by a local editor');
    await click('Planner', side);
    await wait('!!document.querySelector("button[aria-label=\\"Resume task Study trees\\"]")', 'Resume task missing');
    await evaluate('document.querySelector(\'button[aria-label="Resume task Study trees"]\').click()');
    await files();
    await choose('Week 1.pdf');
    await text('Printed label TD-8');
    await region();
    await until(async () => (await request(base + '/resume'))?.task === task, 'Task was not saved with the subject');

    await home();
    await click('＋ Subject', canvas);
    await wait('!!document.querySelector(".modal input[name=name]")', 'New subject form missing');
    await fill('.modal input[name=name]', 'Statistics');
    await click('Create subject', dialog);
    await attach('Create a folder', second, 'Create folder');
    await evaluate(`(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['Imported by drag and drop'], 'Imported.txt', { type: 'text/plain' }));
      document.querySelector('.subject-drop').dispatchEvent(new DragEvent('drop', {
        dataTransfer: transfer, bubbles: true, cancelable: true,
      }));
    })()`);
    await text('Imported.txt');
    assert.equal(await readFile(join(second, 'Imported.txt'), 'utf8'), 'Imported by drag and drop');
    await click('New file', canvas);
    await wait('!!document.querySelector(".modal input[name=path]")', 'New file form missing');
    await fill('.modal input[name=path]', 'Statistics.md');
    await click('Create', dialog);
    await wait('!!document.querySelector("textarea.editor")', 'New file did not open');
    await fill('textarea.editor', 'Statistics practice');
    await until(async () => (await readFile(join(second, 'Statistics.md'), 'utf8')) === 'Statistics practice', 'File edit did not reach disk');
    await stop();
    await start(4, until);
    await visit('/?fixture=restart');
    await text('University subjects');
    await choose('Statistics');
    await editor('Statistics practice');
    await home();
    await choose('Algorithms');
    await text('Printed label TD-8');
    await region();
    assert.equal((await request(base + '/resume')).task, task);
    await rename(join(course, 'Week 1.pdf'), join(temp, 'removed.pdf'));
    await evaluate("window.dispatchEvent(new Event('focus'))");
    await text('Relink file');
    await rename(join(temp, 'removed.pdf'), join(course, 'Relinked.pdf'));
    await click('Relink file', canvas);
    await wait('!!document.querySelector(".modal input[name=path]")', 'Relink form missing');
    await fill('.modal input[name=path]', 'Relinked.pdf');
    await click('Relink', dialog);
    await text('Printed label TD-8');
    await region();
    assert.equal((await request(base + '/disk/' + lecture)).path, 'Relinked.pdf');

    await stop();
    await start(3, until);
    await visit('/?fixture=rollback#w/' + wid + '/note/' + nid);
    await editor('V3 saved text');
    assert.equal(await evaluate('localStorage.getItem(' + JSON.stringify(v3Draft) + ')'), originalDraft);
    console.log('V4 Chrome verification passed subject folders, draft migration, PDF region and image notes, large CSV, external edits, per-subject resume, relinking and V3 rollback.');
  });
} finally {
  await stop();
  await rm(temp, { recursive: true, force: true });
}
