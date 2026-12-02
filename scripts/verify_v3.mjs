import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { withBrowser } from './browser.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const temp = await mkdtemp(join(tmpdir(), 'studyflow-v3-'));
const previous = join(temp, 'v2.db');
const frontend = process.env.STUDYFLOW_VERIFY_FRONTEND_PORT || '5182';
const backend = process.env.STUDYFLOW_VERIFY_BACKEND_PORT || '8772';
const origin = 'http://127.0.0.1:' + frontend;
const env = {
  ...process.env, STUDYFLOW_V2_DB: previous, STUDYFLOW_DB: join(temp, 'absent.db'),
  STUDYFLOW_FRONTEND_PORT: frontend, STUDYFLOW_BACKEND_PORT: backend,
};
delete env.STUDYFLOW_V3_DB;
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
  const runtime = version === 3 ? { ...env, STUDYFLOW_V3_DB: join(temp, 'v3.db') } : env;
  server = spawn(join(root, 'launch_v' + version + '.sh'), { cwd: root, env: runtime, stdio: 'inherit' });
  await until(() => request('/storage').then(data => data.version === version), 'Studio V' + version + ' did not start');
}

try {
  await withBrowser(origin, async ({ send, evaluate, until, click, viewport, capture }) => {
    await viewport(1366, 800);
    await send('Page.enable');
    const wait = (script, message) => until(() => evaluate(script), message);
    const go = (hash = '') => send('Page.navigate', { url: origin + '/' + hash });
    const reloadAt = (url, message) => until(async () => {
      if (!await evaluate('location.href === ' + JSON.stringify(url) + ' && document.readyState === "complete"')) return false;
      await send('Page.reload');
      return true;
    }, message);
    const write = (value, selector = 'textarea.editor') => evaluate(`
      (() => {
        const element = document.querySelector(${JSON.stringify(selector)});
        const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, ${JSON.stringify(value)});
        element.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);
    const value = expected => wait('document.querySelector("textarea.editor")?.value === ' + JSON.stringify(expected), 'Unexpected note content');

    await start(2, until);
    const { id: wid } = await request('/workspaces', 'POST', { name: 'V3 reliability workspace' });
    const base = '/workspaces/' + wid;
    const { id: mid } = await request(base + '/modules', 'POST', { title: 'Numbers' });
    const { id: cid } = await request(base + '/modules/' + mid + '/concepts', 'POST', { title: 'Counting', objective: 'Count items' });
    const { id: nid } = await request(base + '/notes', 'POST', { title: 'Migration note', body: 'V2 saved version' });
    const note = base + '/notes/' + nid;
    const hash = '#w/' + wid + '/note/' + nid;
    const legacy = 'studyflow:draft' + note;

    const fixture = new DatabaseSync(previous);
    try {
      fixture.exec('PRAGMA busy_timeout=5000');
      fixture.prepare("INSERT INTO materials(concept_id,kind,content) VALUES(?,'Understand','A saved lesson about counting.')").run(cid);
      const { lastInsertRowid: qid } = fixture.prepare(`
        INSERT INTO questions(concept_id,kind,stage,prompt,options,expected,rationale)
        VALUES(?,'Mathematics','Evaluate','4 + 1','[]','5','Add one.')
      `).run(cid);
      const { lastInsertRowid: eid } = fixture.prepare("INSERT INTO exams(wid,title,minutes) VALUES(?,'Saved practice exam',0)").run(wid);
      fixture.prepare('INSERT INTO exam_items(exam_id,qid) VALUES(?,?)').run(eid, qid);
    } finally {
      fixture.close();
    }

    await go(hash);
    await value('V2 saved version');
    const legacyDraft = JSON.stringify({ ...await request(note), body: 'V2 recovery draft' });
    await evaluate('localStorage.setItem(' + JSON.stringify(legacy) + ',' + JSON.stringify(legacyDraft) + ')');
    await stop();
    await start(3, until);
    await reloadAt(origin + '/' + hash, 'Note URL did not finish loading after the V3 upgrade');
    await wait('document.body.innerText.includes("Recoverable drafts")', 'Imported draft was not offered');
    await click('Migration note', "document.querySelector('.canvas')");
    await value('V2 recovery draft');
    await click('Save draft');
    await until(async () => (await request(note)).body === 'V2 recovery draft', 'Imported draft did not save into V3');

    await evaluate(`
      (() => {
        const fetchSaved = window.fetch;
        let held = false;
        window.fetch = async (...args) => {
          if (!held && args[0] === ${JSON.stringify('/api' + note)} && args[1]?.method === 'PUT') {
            held = true;
            await new Promise(resolve => { window.releaseNoteSave = resolve; });
          }
          return fetchSaved(...args);
        };
      })()
    `);
    await write('First in-flight edit');
    await wait('typeof window.releaseNoteSave === "function"', 'Autosave did not start');
    await click('Overview', "document.querySelector('.side')");
    await wait('document.querySelector("textarea.editor") === null', 'Editor did not unmount');
    await click('Migration note', "document.querySelector('.editor-strip')");
    await value('First in-flight edit');
    await write('Edit after reopening');
    await evaluate('window.releaseNoteSave()');
    await until(async () => (await request(note)).body === 'Edit after reopening', 'Latest edit did not survive navigation');
    await wait('document.querySelector(".editor-save")?.dataset.saved === "true"', 'Editor did not settle');

    const before = await request(note);
    const { id, wid: owner, updated_at, ...editable } = before;
    await request(note, 'PUT', { ...editable, body: 'Saved from another editor' });
    await write('Conflicting local edit');
    await wait('document.body.innerText.includes("Resolve revision conflict")', 'Revision conflict was not shown');
    await wait('document.body.textContent.includes("Saved from another editor")', 'Saved revision was not available for review');
    await value('Conflicting local edit');
    await evaluate('document.querySelector(".canvas details").open = true');
    await capture('revision-conflict');
    await click('Keep both versions');
    await until(async () => (await request(base)).notes.some(n => n.title === 'Migration note (recovered draft)'), 'Recovery copy was not created');
    assert.equal((await request(note)).body, 'Saved from another editor');

    await click('Learning path', "document.querySelector('.side')");
    await click('Counting', "document.querySelector('.canvas')");
    await wait('document.body.innerText.includes("A saved lesson about counting.")', 'Saved lesson did not survive upgrade');
    await click('Exams', "document.querySelector('.side')");
    await click('Saved practice exam');
    await click('Start untimed exam');
    const answer = '.canvas textarea[aria-label="Your answer"]';
    await wait('!!document.querySelector(' + JSON.stringify(answer) + ')', 'Exam answer field did not open');
    await write('5', answer);
    await click('Save answer');
    await wait('[...document.querySelectorAll(".canvas small")].some(item => item.textContent === "Saved")', 'Answer was not saved');
    await click('Submit saved answers');
    await wait('document.querySelector(".canvas")?.innerText.includes("100%")', 'Saved exam did not grade');
    const examUrl = await evaluate('location.href');
    await stop();
    await start(3, until);
    await reloadAt(examUrl, 'Exam URL did not finish loading after the V3 restart');
    await wait('document.querySelector(".canvas")?.innerText.includes("100%")', 'Exam result was lost on restart');
    await capture('exam-restart');
    await stop();
    await start(2, until);
    await go(hash);
    await reloadAt(origin + '/' + hash, 'Rollback note URL did not finish loading');
    await value('V2 saved version');
    assert.equal(await evaluate('localStorage.getItem(' + JSON.stringify(legacy) + ')'), legacyDraft);
    await wait('document.body.innerText.includes("Recoverable drafts")', 'V2 recovery draft was lost on rollback');
    console.log('V3 browser verification passed migration, autosave navigation, revision conflicts, study and rollback.');
  });
} finally {
  await stop();
  await rm(temp, { recursive: true, force: true });
}
