// Render the real React views with a fixture workspace. Browser behavior is checked separately.
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import assert from 'node:assert/strict';
import { Ctx } from '../src/shared';
import { Notebook, Library } from '../src/writing';
import { Learning, Revision, Exams } from '../src/study';
import { Labs, Planner } from '../src/labs';
const noop = () => { };
const workspace = {
  wid: 1,
  base: '/workspaces/1',
  tick: 0,
  data: {
    workspace: { name: 'Test subject', objective: 'Review lists' },
    notes: [
      {
        id: 2,
        title: 'Loop invariants',
        folder: 'Week 1',
        tags: 'algorithms',
        language: '',
        updated_at: '2026-01-01'
      }
    ],
    resources: [{ id: 3, title: 'Lecture slides', kind: 'pdf' }],
    concepts: [],
    modules: [{ id: 1, title: 'Arrays', expanded: 0 }],
    cards: [],
    exams: [],
    focus: [],
    tasks: []
  },
  reload: noop,
  open: noop,
  form: noop,
  error: noop,
  job: async () => { },
  select: noop,
  ask: noop
};
for (const [view, text] of [
  [<Notebook code={false} />, 'Loop invariants'],
  [<Notebook code />, 'Code laboratory'],
  [<Library />, 'Lecture slides'],
  [<Learning />, 'Generate module concepts'],
  [<Revision />, 'No flashcards are due'],
  [<Exams />, 'Generate exam'],
  [<Planner />, 'Focus timer'],
  [<Labs />, 'Coefficient']
] as const) {
  const html = renderToStaticMarkup(<Ctx.Provider value={workspace}>{view}</Ctx.Provider>);
  assert.ok(html.includes(text), text);
}
console.log('Eight React screen renders passed.');

import { IconButton, Splitter } from '../src/ui';
const handle = renderToStaticMarkup(<Splitter label="Explorer width" min={180} max={360} value={248} direction={1} resize={noop}/>);
for (const attribute of ['role="separator"', 'tabindex="0"', 'aria-orientation="vertical"', 'aria-label="Explorer width"', 'aria-valuenow="248"']) {
  assert.ok(handle.toLowerCase().includes(attribute.toLowerCase()), attribute);
}
const button = renderToStaticMarkup(<IconButton label="Toggle explorer" name="explorer" aria-expanded={false}/>);
assert.ok(button.includes('aria-label="Toggle explorer"') && button.includes('aria-expanded="false"') && button.includes('aria-hidden="true"'));
const chart = renderToStaticMarkup(<Ctx.Provider value={workspace}><Labs/></Ctx.Provider>);
for (const label of ['121 points','View plotted values','Coefficient exact value','role="img"']) assert.ok(chart.includes(label),label);
console.log('Splitter, icon control and scientific chart accessibility markup passed.');
