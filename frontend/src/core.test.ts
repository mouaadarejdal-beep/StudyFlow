import test from 'node:test';
import assert from 'node:assert/strict';
import { dateKey, minutesFocused, openTab, regression, searchFrames, sortFrames, stats } from './core.ts';
test('tabs identify files by kind and persistent ID', () => {
  const t = { kind: 'note', id: 8, title: 'Methods' };
  assert.equal(openTab([t], t).length, 1);
  assert.equal(openTab([t], { ...t, kind: 'resource' }).length, 2);
});
test('statistics and fitted line use numeric evidence', () => {
  assert.equal(stats([]), null);
  assert.equal(stats([8, 2, 4, 6])?.median, 5);
  const fit = regression([[0, 1], [1, 3], [2, 5]])!;
  assert.ok(Math.abs(fit.slope - 2) < 1e-12);
  assert.ok(Math.abs(fit.intercept - 1) < 1e-12);
  assert.equal(regression([[3, 1], [3, 4]]), null);
});
test('sorting and searching traces preserve the input', () => {
  const x = [5, 1, 3];
  assert.deepEqual(sortFrames(x).at(-1), [1, 3, 5]);
  assert.deepEqual(x, [5, 1, 3]);
  assert.deepEqual(searchFrames([1, 3, 5], 5), [1, 2]);
  assert.deepEqual(searchFrames([], 5), []);
});
test('focus duration clips to the calendar day and target duration', () => {
  const now = new Date(2026, 1, 2, 0, 10), s = now.getTime() / 1000;
  assert.equal(dateKey(now), '2026-02-02');
  assert.equal(minutesFocused([{ started: s - 1200, seconds: 1800 }], 1, now), 10);
  assert.equal(minutesFocused([{ started: s - 300, seconds: 120 }], 1, now), 2);
});

import { readFileSync } from 'node:fs';
import { normalizePanels, panelDefaults, readEditors, readPanels, motionSetting, jobLabel } from './workbench.ts';
test('panel restoration bounds sizes and rejects malformed preferences', () => {
  assert.deepEqual(normalizePanels(null), panelDefaults);
  assert.deepEqual(normalizePanels({explorer: false, companion: false, explorerWidth: 800, companionWidth: -70}),
    {explorer:false, companion:false, explorerWidth:360, companionWidth:280});
  assert.equal(normalizePanels({companionWidth: NaN}).companionWidth, 336);
  assert.equal(motionSetting('Reduced'), 'Reduced');
  assert.equal(motionSetting('invalid'), 'System');
});
test('workspace preferences restore independent geometry and retain only editor references', () => {
  const values: Record<string,string> = {};
  Object.defineProperty(globalThis, 'localStorage', { configurable:true, value:{getItem:(k:string) => values[k] ?? null} });
  try {
    values['studyflow:layout.v1.3'] = JSON.stringify({...panelDefaults, explorerWidth: 202});
    assert.equal(readPanels(3).explorerWidth,202);
    assert.equal(readPanels(4).explorerWidth,248);
    values['studyflow:tabs3'] = JSON.stringify({tabs:[null,{kind:'note',id:1,title:'Notes',body:'private draft'}],active:{kind:'note',id:1,title:'Notes'}});
    const editors = readEditors(3);
    assert.deepEqual(editors.active, {kind:'note',id:1,title:'Notes'});
    assert.equal(editors.tabs.length,2);
    values['studyflow:tabs3'] = '{';
    assert.equal(readEditors(3).active.kind,'Overview');
  } finally {
    Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
test('queue labels distinguish backend lifecycle states', () => {
  assert.deepEqual(['queued','running','done','cancelled','failed'].map(jobLabel), ['Queued','Running','Completed','Cancelled','Failed']);
});
test('OBSIDIAN theme pairs meet text, control and focus contrast thresholds', () => {
  const css = readFileSync(new URL('./styles/tokens.css',import.meta.url), 'utf8');
  const blocks = [...css.matchAll(/:root[^{}]*\{([^}]+)\}/g)];
  assert.equal(blocks.length, 2);
  const tokens = new Map<string,string>();
  function luminance(hex: string) {
    const rgb = hex.match(/\w\w/g)!.map(s => parseInt(s,16)/255)
      .map(x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4);
    return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
  }
  for (const [,block] of blocks) {
    for (const [,name,value] of block.matchAll(/--([\w-]+):\s*#([\da-f]{6});/gi)) tokens.set(name,value);
    const check = (fg:string,bg:string,min:number) => {
      const [a,b] = [luminance(tokens.get(fg)!),luminance(tokens.get(bg)!)].sort((x,y) => y-x);
      const contrast = (a+.05)/(b+.05);
      assert.ok(contrast >= min, fg + ' on ' + bg + ' = ' + contrast.toFixed(2));
      return contrast;
    };
    const scores: number[] = [];
    for (const bg of ['surface-app','surface-sidebar','surface-panel','surface-raised','surface-hover','surface-selected']) {
      for (const fg of ['text-primary','text-secondary','text-muted','secondary','warning','danger','success','info','accent']) scores.push(check(fg,bg,4.5));
      check('border-control',bg,3);
      check('accent',bg,3);
    }
    for (const bg of ['accent','accent-hover','accent-pressed']) scores.push(check('on-accent',bg,4.5));
    console.log('Minimum tested text contrast on ' + tokens.get('surface-app') + ' = ' + Math.min(...scores).toFixed(2) + ':1');
  }
});

import { companionAnswer, fileIdentity, tickLabel } from './core.ts';
test('file labels follow stored language metadata and preserve the editor route', () => {
  assert.deepEqual(fileIdentity({title:'Exercise', language:'python'}), {icon:'code',label:'Python file'});
  assert.deepEqual(fileIdentity({title:'Notes about example.py',language:''}), {icon:'note',label:'Note'});
  assert.equal(fileIdentity({resource_type:'pdf'},'resource').label, 'pdf');
});
test('axis labels round residual noise relative to local spacing', () => {
  assert.equal(tickLabel(-1.615e-16, 6), '0');
  assert.equal(tickLabel(1e-16, 1e-16), '1e-16');
});
test('saved answers keep code and mathematical steps and use explicit answer boundaries', () => {
  const answer = 'First, expand (x+1)².\n\n```python\nprint("</think>")\n```';
  assert.equal(companionAnswer({message:{thinking:'private', content:answer}}), answer);
  assert.equal(companionAnswer({thinking:'private'}), '');
  assert.equal(companionAnswer('Planning\n</think>\n\n'+answer), answer);
  assert.equal(companionAnswer('<think>\nIncomplete'), '');
  assert.equal(companionAnswer(answer), answer);
});
