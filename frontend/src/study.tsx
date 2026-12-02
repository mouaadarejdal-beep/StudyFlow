import { useEffect, useState } from 'react';
import { api, companionAnswer, fileIdentity, dateKey, Row } from './core';
import { Empty, Item, makeNote, Markdown, Section, Title, useData, useW, Workspace } from './shared';
import { newModule } from './shared';
const types = ['Multiple choice', 'Short answer', 'Conceptual', 'Mathematics', 'Programming'];

export function editConcept(w: Workspace, mid: number, c?: Row) {
  w.form({
    title: c ? 'Edit concept' : 'New concept',
    submit: 'Save concept',
    fields: [
      { name: 'title', label: 'Title', required: true, value: c?.title },
      { name: 'objective', label: 'Objective', required: true, value: c?.objective },
      {
        name: 'minutes',
        label: 'Estimated minutes',
        type: 'number',
        min: 1,
        max: 240,
        value: String(c?.minutes || 15)
      },
      { name: 'application', label: 'Practical application', value: c?.application },
      {
        name: 'requires',
        label: 'Prerequisite IDs (comma separated)',
        value: c?.requires.join(', ') || ''
      }
    ],
    save: async (v) => {
      await api(w.base + (c ? '/concepts/' + c.id : '/modules/' + mid + '/concepts'), c ? 'PUT' : 'POST', {
        title: v.title,
        objective: v.objective,
        application: v.application,
        minutes: +v.minutes,
        prerequisites: v.requires.split(',').map(x => +x.trim()).filter(Boolean)
      });
      w.reload();
    }
  });
}

export function Learning() {
  const w = useW(), d = w.data;
  return <>
    <Title eyebrow={d.workspace.name} title="Learning path">
      <button className="primary" onClick={() => newModule(w)}>＋ {w.version === 4 ? 'Chapter' : 'Module'}</button>
    </Title>
    <p className="lead">{d.workspace.objective}</p>
    {!d.modules.length && <Empty><button onClick={() => w.job({ kind: 'outline' })}>Generate path with Qwen</button></Empty>}
    {d.modules.map((m: Row, i: number) => <section key={m.id}>
      <header className="sectionhead">
        <h2><em>{String(i + 1).padStart(2, '0')}</em> {m.title}</h2>
        <button onClick={() => editConcept(w, m.id)}>＋ Concept</button>
      </header>
      {d.concepts.filter((c: Row) => c.module_id === m.id).map((c: Row) => <Item
        key={c.id}
        icon="learning"
        title={c.title}
        detail={'#' + c.id + ' · ' + c.minutes + ' min · ' + c.status}
        click={() => w.open({ kind: 'concept', id: c.id, title: c.title })} />)}
      {!m.expanded && <button onClick={() => w.job({ kind: 'module', module_id: m.id })}>Generate {w.version === 4 ? 'chapter' : 'module'} concepts</button>}
    </section>)}
  </>;
}
const sections: Record<string, string> = {
  Lesson: 'Understand',
  Examples: 'Explore',
  'Personal notes': '',
  Resources: '',
  Practice: 'Practice',
  Assessment: 'Evaluate',
  Revision: 'Remember',
  Discussions: ''
};

export function ConceptView({ id }: {
  id: number;
}) {
  const w = useW(),
    { value: c, error } = useData(w.base + '/concepts/' + id, w.tick),
    [section, setSection] = useState(''),
    [type, choose] = useState(types[0]),
    [qid, setQ] = useState(0),
    [answer, respond] = useState('');
  useEffect(() => { w.select({ concept_id: id }); }, [id]);
  useEffect(() => {
    if (c && !section) {
      setSection(Object.keys(sections).find(k => sections[k] === c.session?.stage) || 'Lesson');
      void api(w.base + '/concepts/' + id + '/visit?stage=' + (c.session?.stage || 'Understand'), 'POST').then(w.reload);
    }
  }, [!!c]);
  if (!c)
    return <Empty>{error || 'Loading concept…'}</Empty>;
  const stage = sections[section],
    material = c.materials.find((r: Row) => !r.query && r.kind === stage),
    qs = c.questions.filter((q: Row) => q.stage === stage),
    q = qs.find((r: Row) => r.id === qid) || qs[0],
    model = w.data.concepts.find((r: Row) => r.id === id);
  const select = async (k: string) => {
    setSection(k);
    respond('');
    if (sections[k])
      await api(w.base + '/concepts/' + id + '/visit?stage=' + sections[k], 'POST').then(w.reload);
  };
  return <>
    <Title eyebrow={c.module + ' / ' + (model?.status || 'Concept')} title={c.title}>
      <button onClick={() => editConcept(w, c.module_id, model)}>Edit concept</button>
    </Title>
    <p className="lead">{c.objective}</p>
    <div className="segments">
      {Object.keys(sections).map(k => <button className={k === section ? 'active' : ''} key={k} onClick={() => void select(k)}>{k}</button>)}
    </div>
    {['Lesson', 'Examples', 'Revision'].includes(section) && <>
      {material ? <Markdown text={material.content} /> : <Empty>This section is ready to generate.</Empty>}
      <div className="toolbar wrap">
        <button
          className="primary"
          onClick={() => w.job({ kind: 'lesson', concept_id: id, stage, regenerate: !!material })}>
          {material ? 'Regenerate section' : 'Generate section'}
        </button>
        {['Explain selected text', 'Explain more simply', 'Explain in greater depth', 'Give another example', 'Show practical applications', 'Identify prerequisites'].map(a => <button key={a} onMouseDown={e => e.preventDefault()} onClick={() => w.ask(a)}>{a}</button>)}
        <button onClick={() => w.ask('Propose flashcards for this lesson.', 'Knowledge organizer', true)}>Create flashcards</button>
      </div>
    </>}
    {section === 'Personal notes' && <>
      <button onClick={() => makeNote(w, { concept_id: id })}>＋ Concept note</button>
      {w.data.notes.filter((n: Row) => n.concept_id === id).map((n: Row) => <Item key={n.id} icon={fileIdentity(n).icon} detail={fileIdentity(n).label} title={n.title} click={() => w.open({ kind: 'note', id: n.id, title: n.title })} />)}
    </>}
    {section === 'Resources' && <>
      {w.data.resources.map((r: Row) => <Item
        key={r.id}
        icon="library"
        title={r.title}
        detail={r.kind}
        click={() => w.open({ kind: 'resource', id: r.id, title: r.title })} />)}
      {!w.data.resources.length && <Empty>Import course material into this workspace’s library.</Empty>}
    </>}
    {['Practice', 'Assessment'].includes(section) && <>
      <div className="toolbar">
        <select value={type} onChange={e => choose(e.target.value)}>{types.map(t => <option key={t}>{t}</option>)}</select>
        <button onClick={() => w.job({ kind: 'question', stage, concept_id: id, qtype: type })}>Generate exercise</button>
      </div>
      {q && <>
        <select aria-label="Saved questions" value={q.id} onChange={e => {
          setQ(+e.target.value);
          respond('');
        }}>
          {qs.map((r: Row) => <option key={r.id} value={r.id}>{r.prompt.slice(0, 90)}</option>)}
        </select>
        <Markdown text={q.prompt} />
        <Answer q={q} value={answer} set={respond} />
        <button
          className="primary"
          disabled={!answer.trim()}
          onClick={async () => {
            await w.job({ kind: 'grade', question_id: q.id, prompt: answer });
            respond('');
          }}>Evaluate answer</button>
      </>}
      <Section name="Assessment history">
        {c.history.map((a: Row, i: number) => <details key={i}>
          <summary>{a.score}% · {a.method} · {a.prompt}</summary>
          <pre>{a.response}</pre>
          <p>{a.feedback}</p>
        </details>)}
      </Section>
    </>}
    {section === 'Discussions' && <>
      <button onClick={() => w.ask('Help me understand ' + c.title)}>Ask about this concept</button>
      {c.materials.filter((m: Row) => m.query).map((m: Row) => <details key={m.id}><summary>{m.query}</summary><Markdown text={m.content} /></details>)}
      <ConceptThreads id={id} />
    </>}
  </>;
}

function ConceptThreads({ id }: {
  id: number;
}) {
  const w = useW(), r = useData<Row[]>(w.base + '/concepts/' + id + '/threads', w.tick);
  return <>
    {r.value?.map(j => <details key={j.id}><summary>{JSON.parse(j.params).prompt}</summary><Markdown text={companionAnswer(JSON.parse(j.result), JSON.parse(j.params).answer_format === 'markdown') || 'No final answer was saved.'} /></details>)}
  </>;
}

function Answer({ q, value, set }: {
  q: Row;
  value: string;
  set: (s: string) => void;
}) {
  return q.kind === 'Multiple choice' ? <div className="choices">
    {JSON.parse(q.options).map((opt: string) => <label key={opt}><input type="radio" checked={value === opt} onChange={() => set(opt)} />{opt}</label>)}
  </div> : <textarea
    aria-label="Your answer"
    placeholder="Write your answer…"
    value={value}
    maxLength={2000}
    onChange={e => set(e.target.value)} />;
}

function ConceptGraph({ nodes, related }: {
  nodes: Row[];
  related: Row[];
}) {
  const w = useW(), visible = nodes.slice(0, 48), byId = new Map(visible.map(n => [n.id, n]));
  const depth = new Map<number, number>();
  function layer(n: Row): number {
    if (depth.has(n.id))
      return depth.get(n.id)!;
    depth.set(n.id, 0);
    const earlier = n.requires.filter((id: number) => byId.has(id));
    const l = earlier.length ? 1 + Math.max(...earlier.map((id: number) => layer(byId.get(id)!))) : 0;
    depth.set(n.id, l);
    return l;
  }
  const columns: Row[][] = [];
  visible.forEach(n => (columns[layer(n)] ??= []).push(n));
  const points = new Map<number, [
    number,
    number
  ]>();
  columns.forEach((col, x) => col.forEach((n, y) => points.set(n.id, [x * 170 + 20, y * 58 + 26])));
  const edges = visible.flatMap(n => n.requires.filter((i: number) => points.has(i)).map((id: number) => ({ a: id, b: n.id, prereq: true })));
  related.filter(e => points.has(e.a) && points.has(e.b)).forEach(e => edges.push({ a: e.a, b: e.b, prereq: false }));
  if (!visible.length)
    return null;
  return <div className="graphscroll">
    <svg
      width={columns.length * 170 + 30}
      height={Math.max(...columns.map(c => c.length)) * 58 + 12}
      aria-label="Concept graph. Prerequisites run from left to right; dashed lines connect related concepts.">
      {edges.map((e, i) => {
        const [x, y] = points.get(e.a)!, [u, v] = points.get(e.b)!;
        return <line
          key={i}
          x1={x + 65}
          y1={y}
          x2={u + 65}
          y2={v}
          stroke="var(--secondary)"
          strokeDasharray={e.prereq ? undefined : '3 4'} />;
      })}
      {visible.map(n => {
        const [x, y] = points.get(n.id)!;
        const open = () => w.open({ kind: 'concept', id: n.id, title: n.title }, n.wid);
        return <g
          key={n.id}
          role="button"
          tabIndex={0}
          aria-label={n.title}
          onClick={open}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
          }}>
          <title>{n.title + ' · ' + n.status}</title>
          <rect
            x={x}
            y={y - 16}
            width={136}
            height={32}
            rx={4}
            fill="var(--surface-panel)"
            stroke={n.status === 'Mastered' ? 'var(--success)' : 'var(--border-control)'} />
          <text x={x + 8} y={y + 4} fill="var(--text-primary)" fontSize={12}>
            {n.title.length > 18 ? n.title.slice(0, 17) + '…' : n.title}
          </text>
        </g>;
      })}
    </svg>
  </div>;
}

export function Knowledge() {
  const w = useW(),
    { value: g } = useData('/knowledge', w.tick),
    [scope, setScope] = useState('workspace'),
    [a, setA] = useState(0),
    [b, setB] = useState(0);
  if (!g)
    return <Empty>Loading knowledge map…</Empty>;
  const nodes = g.nodes.filter((n: Row) => scope === 'all' || n.wid === w.wid),
    names = new Map<number, string>(g.nodes.map((n: Row) => [n.id, n.title]));
  return <>
    <Title title="Knowledge map" eyebrow="Concept relationships" />
    <select value={scope} onChange={e => setScope(e.target.value)}>
      <option value="workspace">Current workspace</option>
      <option value="all">All workspaces</option>
    </select>
    <ConceptGraph nodes={nodes} related={g.related} />
    {nodes.map((c: Row) => <div className="knowledge" key={c.id}>
      <Item
        icon="learning"
        title={c.title}
        detail={c.subject + ' · ' + c.status + ' · ' + (c.score ?? '—') + '%'}
        click={() => w.open({ kind: 'concept', id: c.id, title: c.title }, c.wid)} />
      {c.requires.length > 0 && <small>Requires　{c.requires.map((id: number) => names.get(id)).join(' → ')}</small>}
      {g.related.filter((r: Row) => [r.a, r.b].includes(c.id)).map((r: Row) => <small key={r.a + ':' + r.b}>Related　{names.get(r.a === c.id ? r.b : r.a)}</small>)}
    </div>)}
    {!nodes.length && <Empty>Add concepts to build your knowledge map.</Empty>}
    <Section name="Connect related concepts">
      <div className="toolbar">
        <select value={a} onChange={e => setA(+e.target.value)}>
          <option value={0}>Current concept</option>
          {w.data.concepts.map((c: Row) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <select value={b} onChange={e => setB(+e.target.value)}>
          <option value={0}>Related concept</option>
          {g.nodes.filter((c: Row) => c.id !== a).map((c: Row) => <option key={c.id} value={c.id}>{c.subject} / {c.title}</option>)}
        </select>
        {[true, false].map(on => <button
          key={String(on)}
          disabled={!a || !b || a === b}
          onClick={async () => {
            await api(w.base + '/concepts/' + a + '/related/' + b + '?linked=' + on, 'PUT');
            w.reload();
          }}>
          {on ? 'Link' : 'Unlink'}
        </button>)}
      </div>
    </Section>
  </>;
}

function cardForm(w: Workspace, c?: Row) {
  w.form({
    title: c ? 'Edit flashcard' : 'New flashcard',
    submit: 'Save card',
    fields: [
      { name: 'deck', label: 'Deck', required: true, value: c?.deck || 'General' },
      { name: 'front', label: 'Question', required: true, value: c?.front },
      { name: 'back', label: 'Answer', required: true, type: 'textarea', value: c?.back }
    ],
    save: async (v) => {
      await api(w.base + '/cards' + (c ? '/' + c.id : ''), c ? 'PUT' : 'POST', v);
      w.reload();
    }
  });
}

export function Revision() {
  const w = useW(), [deck, choose] = useState(''), [reveal, flip] = useState(0);
  const cards = w.data.cards.filter((c: Row) => !deck || c.deck === deck),
    due = cards.filter((c: Row) => c.due <= dateKey()),
    card = due[0];
  return <>
    <Title eyebrow={w.data.workspace.name} title="Revision center">
      <button className="primary" onClick={() => cardForm(w)}>＋ Flashcard</button>
    </Title>
    <div className="toolbar">
      <select value={deck} onChange={e => choose(e.target.value)}>
        <option value="">All decks</option>
        {[...new Set<string>(w.data.cards.map((c: Row) => c.deck))].map(d => <option key={d}>{d}</option>)}
      </select>
      <small>{due.length} due today</small>
    </div>
    {card ? <div className="flash">
      <small>{card.deck}</small>
      <h2>{card.front}</h2>
      {reveal === card.id ? <>
        <Markdown text={card.back} />
        <div className="actions">
          {[false, true].map(ok => <button
            key={String(ok)}
            onClick={async () => {
              await api(w.base + '/cards/' + card.id + '/review?remembered=' + ok, 'POST');
              flip(0);
              w.reload();
            }}>
            {ok ? 'Remembered' : 'Review tomorrow'}
          </button>)}
        </div>
      </> : <button onClick={() => flip(card.id)}>Reveal answer</button>}
    </div> : <Empty>No flashcards are due.</Empty>}
    <Section name="Saved cards">
      {cards.map((c: Row) => <Item key={c.id} icon="revision" title={c.front} detail={c.deck + ' · due ' + c.due} click={() => cardForm(w, c)} />)}
    </Section>
    <Section name="Concepts to revisit">
      {w.data.concepts.filter((c: Row) => c.status === 'Needs review').map((c: Row) => <Item
        key={c.id}
        icon="revision"
        title={c.title}
        detail={c.mistakes + ' recorded mistakes'}
        click={() => w.open({ kind: 'concept', id: c.id, title: c.title })} />)}
    </Section>
  </>;
}

export function Exams() {
  const w = useW(),
    [source, set] = useState('Subject'),
    [cs, choose] = useState<number[]>([]),
    [rid, res] = useState(0),
    [chunk, part] = useState(0),
    [qtype, qt] = useState(types[0]),
    [count, num] = useState(3),
    [minutes, duration] = useState(0),
    [diff, level] = useState('Intermediate'),
    [name, title] = useState('Practice exam');
  const r = useData(rid ? w.base + '/resources/' + rid : '');
  return <>
    <Title title="Exam simulator" eyebrow={w.data.workspace.name} />
    <form
      onSubmit={e => {
        e.preventDefault();
        void w.job({
          kind: 'exam',
          prompt: name,
          count,
          minutes,
          difficulty: diff,
          qtype,
          concepts: source === 'Concepts' ? cs : [],
          weaknesses: source === 'Weak concepts',
          chunk_id: source === 'Document excerpt' ? chunk : null
        });
      }}>
      <div className="fields">
        <label>Exam title<input value={name} onChange={e => title(e.target.value)} required /></label>
        <label>Source<select value={source} onChange={e => set(e.target.value)}>
          {['Subject', 'Concepts', 'Weak concepts', 'Document excerpt'].map(x => <option key={x}>{x}</option>)}
        </select></label>
        {source === 'Concepts' && <label>Concepts<select
          multiple
          required
          value={cs.map(String)}
          onChange={e => choose([...e.target.selectedOptions].map(x => +x.value))}>
          {w.data.concepts.map((c: Row) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select></label>}
        {source === 'Document excerpt' && <>
          <label>Document<select value={rid} onChange={e => {
            res(+e.target.value);
            part(0);
          }}>
            <option value={0}>Choose document</option>
            {w.data.resources.filter((r: Row) => r.document_id).map((r: Row) => <option key={r.id} value={r.id}>{r.title}</option>)}
          </select></label>
          <label>Excerpt<select value={chunk} onChange={e => part(+e.target.value)}>
            <option value={0}>Choose excerpt</option>
            {r.value?.chunks.map((c: Row) => <option key={c.id} value={c.id}>Page {c.page} · excerpt {c.position + 1}</option>)}
          </select></label>
        </>}
        <label>Question type<select value={qtype} onChange={e => qt(e.target.value)}>{types.map(t => <option key={t}>{t}</option>)}</select></label>
        <label>Difficulty<select value={diff} onChange={e => level(e.target.value)}>
          {['Foundation', 'Intermediate', 'Advanced'].map(t => <option key={t}>{t}</option>)}
        </select></label>
        <label>Questions<input type="number" min={1} max={12} value={count} onChange={e => num(+e.target.value)} /></label>
        <label>Time limit (0 = untimed)<input type="number" min={0} max={180} value={minutes} onChange={e => duration(+e.target.value)} /></label>
      </div>
      <button className="primary" disabled={!w.data.concepts.length || source === 'Document excerpt' && !chunk}>Generate exam</button>
    </form>
    {!w.data.concepts.length && <p>Add a concept to organize assessment evidence.</p>}
    <Section name="Saved attempts">
      {w.data.exams.map((e: Row) => <Item
        key={e.id}
        icon="exam"
        title={e.title}
        detail={e.finished ? 'Submitted' : e.started ? 'In progress' : 'Ready'}
        click={() => w.open({ kind: 'exam', id: e.id, title: e.title })} />)}
    </Section>
  </>;
}

export function ExamView({ id }: {
  id: number;
}) {
  const w = useW(),
    path = w.base + '/exams/' + id,
    { value: e } = useData(path, w.tick),
    [now, time] = useState(Date.now() / 1000),
    [saving, setSaving] = useState(0),
    [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    const t = setInterval(() => time(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, []);
  if (!e)
    return <Empty>Loading exam…</Empty>;
  const left = e.deadline === null ? null : Math.max(0, Math.ceil(e.deadline - now)),
    closed = e.closed || left === 0,
    correcting = ['queued', 'running'].includes(e.correction?.state);
  return <>
    <Title title={e.title} eyebrow="Exam attempt" />
    {!e.started ? <button className="primary" onClick={async () => {
      await api(path + '/start', 'POST');
      w.reload();
    }}>Start {e.minutes ? e.minutes + ' minute' : 'untimed'} exam</button> : <>
      <p>{e.finished ? 'Submitted' : left === null ? 'Untimed' : left + ' seconds remaining'}</p>
      {e.items.map((q: Row, i: number) => <ExamItem key={q.qid} q={q} n={i + 1} closed={closed} save={async answer => {
        setSaving(count => count + 1);
        try {
          await api(path + '/answers/' + q.qid, 'PUT', answer);
        } finally {
          setSaving(count => count - 1);
        }
      }} />)}
      {correcting && <p role="status">Correcting saved answers…</p>}
      {!correcting && !e.corrected && e.correction?.error && <p className="err" role="status">{e.correction.error}</p>}
      {(!e.finished || !e.corrected) && !correcting && <button
        className="primary"
        disabled={saving > 0 || submitting}
        onClick={async () => {
          setSubmitting(true);
          try {
            const j = await api(path + '/finish', 'POST');
            w.reload();
            w.error('Submitted for correction · job #' + j.id);
          } finally {
            setSubmitting(false);
          }
        }}>
        {e.finished ? 'Retry correction' : 'Submit saved answers'}
      </button>}
      {e.corrected && <Section name="Performance">
        <h2>{e.items.length ? Math.round(e.items.reduce((s: number, q: Row) => s + (q.score || 0), 0) / e.items.length) : 0}%</h2>
        <p>{e.answered} of {e.items.length} answered</p>
        <button
          onClick={() => w.ask('Propose a revision session based on recent assessment mistakes.', 'Study planner', true)}>Draft revision session</button>
      </Section>}
    </>}
  </>;
}

function ExamItem({ q, n, closed, save }: {
  q: Row;
  n: number;
  closed: boolean;
  save: (answer: string) => Promise<void>;
}) {
  const [a, set] = useState(q.answer || ''), [msg, report] = useState(''), [busy, setBusy] = useState(false);
  return <section>
    <small>Question {n} · {q.kind}</small>
    <Markdown text={q.prompt} />
    {closed ? <><pre>{q.answer?.trim() ? q.answer : 'Unanswered'}</pre>{q.score != null && <p>{q.score}% · {q.method} · {q.feedback}</p>}</> : <>
      <Answer q={q} value={a} set={v => {
        set(v);
        report('Unsaved');
      }} />
      <button disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          await save(a);
          report('Saved');
        } catch (error) {
          report(String(error));
        } finally {
          setBusy(false);
        }
      }}>{busy ? 'Saving…' : 'Save answer'}</button>
      <small>{msg}</small>
    </>}
  </section>;
}
