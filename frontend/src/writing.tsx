import { useEffect, useRef, useState } from 'react';
import { api, fileIdentity, download, persist, Row, stored } from './core';
import { Empty, Item, makeNote, Markdown, Section, Title, useData, useW } from './shared';

export function Notebook({ code }: {
  code: boolean;
}) {
  const w = useW(), [filter, search] = useState('');
  const files = w.data.notes.filter((n: Row) => (fileIdentity(n).icon === 'code') === code && [n.title, n.folder, n.tags].join(' ').toLowerCase().includes(filter.toLowerCase()));
  return <>
    <Title eyebrow={w.data.workspace.name} title={code ? 'Code laboratory' : 'Notebook'}>
      <button className="primary" onClick={() => makeNote(w, {}, code)}>＋ {code ? 'New file' : 'New note'}</button>
    </Title>
    <input
      className="filter"
      aria-label="Filter notes or code files" placeholder="Filter by title, folder or tag…"
      value={filter}
      onChange={e => search(e.target.value)} />
    {files.map((n: Row) => <Item
      key={n.id}
      icon={fileIdentity(n).icon}
      title={n.title}
      detail={[fileIdentity(n).label, n.folder, n.tags].filter(Boolean).join(' / ')}
      end={n.updated_at.slice(0, 10)}
      click={() => w.open({ kind: 'note', id: n.id, title: n.title })} />)}
    {code && <GitProject />}
    {!files.length && <Empty>{filter ? 'No files match this filter.' : code ? 'Create a Python, C or C++ file to begin.' : 'Create a note to begin.'}</Empty>}
  </>;
}

function GitProject() {
  const w = useW(), { value: p, error } = useData(w.base + '/project', w.tick);
  const link = () => w.form({
    title: 'Connect a Git project',
    submit: 'Connect read-only',
    fields: [{ name: 'path', label: 'Local working tree root', required: true, value: p?.path }],
    save: async (v) => {
      await api(w.base + '/project', 'PUT', v.path);
      w.reload();
    }
  });
  return <Section name="Linked Git project">
    {error && <p className="err">{error}</p>}
    {p?.path ? <>
      <code>{p.path}</code>
      <p>{p.changes.length} staged changes</p>
      {p.changes.map((f: Row) => <pre key={f.file}>{f.status}　{f.file}</pre>)}
      <button onClick={w.reload}>Refresh index</button>
      <button onClick={async () => {
        await api(w.base + '/project', 'PUT', '');
        w.reload();
      }}>Disconnect</button>
    </> : <button onClick={link}>Connect local project</button>}
  </Section>;
}

export function NoteEditor({ id }: {
  id: number;
}) {
  const w = useW(), r = useData(w.base + '/notes/' + id);
  return r.value ? <Editor key={w.wid + ':' + id} server={r.value} /> : <Empty>{r.error || 'Opening file…'}</Empty>;
}

function Editor({ server }: {
  server: Row;
}) {
  const w = useW(),
    path = w.base + '/notes/' + server.id,
    key = 'draft' + path,
    saved = useRef(stored<Row | null>(key, null)),
    [data, set] = useState<Row>(saved.current || server),
    [status, report] = useState(saved.current ? 'Recovered local draft' : 'Saved'),
    [mode, view] = useState('Edit'),
    [runIn, stdin] = useState(''),
    [runOut, stdout] = useState(''),
    [seq, bump] = useState(0);
  const ref = useRef(data),
    version = useRef(data.version),
    dirty = useRef(!!saved.current),
    saving = useRef(false),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    alive = useRef(true),
    selection = useRef(''),
    editor = useRef<HTMLTextAreaElement>(null),
    conflicted = useRef(false);
  const runs = useData<Row[]>(data.language ? path + '/runs' : '', seq);
  function editable(d: Row) {
    const { title, body, folder, tags, language, concept_id, resource_id, anchor } = d;
    return { title, body, folder, tags, language, concept_id, resource_id, anchor, version: version.current };
  }
  async function flush() {
    if (saving.current || !dirty.current || conflicted.current)
      return;
    saving.current = true;
    if (alive.current) report('Saving…');
    try {
      while (dirty.current) {
        const snap = ref.current;
        const r = await api(path, 'PUT', editable(snap));
        version.current = r.version;
        if (ref.current === snap) {
          dirty.current = false;
          w.draftChange?.(server.id, false);
          localStorage.removeItem('studyflow:' + key);
        }
        else
          persist(key, { ...ref.current, version: r.version });
      }
      if (alive.current)
        report('Saved');
      w.reload();
    }
    catch (e) {
      conflicted.current = String(e).includes('newer revision');
      if (alive.current)
        report(String(e));
      else
        w.error(e);
    }
    finally {
      saving.current = false;
    }
  }
  function update(patch: Row) {
    const next = { ...ref.current, ...patch };
    ref.current = next;
    set(next);
    if (!dirty.current) w.draftChange?.(server.id, true);
    dirty.current = true;
    report('Editing');
    persist(key, { ...next, version: version.current });
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 550);
  }
  useEffect(() => {
    alive.current = true;
    w.select({ note_id: server.id });
    if (dirty.current)
      void flush();
    const unload = (e: BeforeUnloadEvent) => {
      if (dirty.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', unload);
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      void flush();
      window.removeEventListener('beforeunload', unload);
    };
  }, []);
  const action = (prompt: string, role = 'Tutor', propose = false) => {
    const el = editor.current;
    const selected = el ? el.value.slice(el.selectionStart, el.selectionEnd).slice(0, 2400) : selection.current;
    w.select({ note_id: server.id, selected });
    w.ask(prompt, role, propose);
  };
  return <>
    <Title eyebrow={data.language ? 'Code laboratory' : data.folder || 'Notebook'} title={data.title}>
      <button onClick={() => download(data.language ? data.title : data.title + '.md', data.body)}>Export</button>
    </Title>
    <div className="toolbar">
      {['Edit', 'Preview'].map(t => <button className={t === mode ? 'active' : ''} key={t} onClick={() => view(t)}>{t}</button>)}
      <small role="status" data-saved={status === 'Saved'} className={status.startsWith('Error') ? 'err' : 'editor-save'}>{status}</small>
    </div>
    {status.startsWith('Error') && <div className="warning">
      <button onClick={() => download(data.title + '.md', data.body)}>Download draft</button>
      <button
        onClick={async () => {
          const newest = await api(path);
          if (!confirm('Replace the current server revision with your local draft?'))
            return;
          version.current = newest.version;
          conflicted.current = false;
          void flush();
        }}>Review and retry save</button>
    </div>}
    {mode === 'Edit' ? <textarea
      className={'editor ' + (data.language ? 'mono' : '')}
      ref={editor}
      aria-label="File content"
      dir={data.language ? 'ltr' : 'auto'}
      spellCheck={!data.language}
      value={data.body}
      maxLength={100000}
      placeholder={data.language ? 'Write your program…' : 'Start writing in Markdown…'}
      onChange={e => update({ body: e.target.value })}
      onSelect={e => {
        const el = e.currentTarget;
        selection.current = el.value.slice(el.selectionStart, el.selectionEnd).slice(0, 2400);
        w.select({ note_id: server.id, selected: selection.current });
      }} /> : <Markdown text={data.body} language={data.language} />}
    <div className="toolbar wrap">
      <button onClick={() => action(data.language ? 'Explain this code.' : 'Explain the selected passage or current note.', data.language ? 'Programming tutor' : 'Tutor')}>Explain selection</button>
      <button onClick={() => action('Summarize this material.', 'Research assistant')}>Summarize</button>
      <button onClick={() => action('Restructure this text as a clearer draft note.', 'Knowledge organizer', true)}>Draft revision</button>
      <button onClick={() => action('Create flashcards from this material.', 'Knowledge organizer', true)}>Draft flashcards</button>
    </div>
    <details>
      <summary>File details and links</summary>
      <div className="fields">
        {['title', 'folder', 'tags', 'anchor'].map(k => <label key={k}>{k}<input value={data[k]} onChange={e => update({ [k]: e.target.value })} /></label>)}
        <label>Linked concept<select value={data.concept_id || ''} onChange={e => update({ concept_id: +e.target.value || null })}>
          <option value="">None</option>
          {w.data.concepts.map((c: Row) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select></label>
        <label>Linked resource<select value={data.resource_id || ''} onChange={e => update({ resource_id: +e.target.value || null })}>
          <option value="">None</option>
          {w.data.resources.map((r: Row) => <option key={r.id} value={r.id}>{r.title}</option>)}
        </select></label>
      </div>
      <small>Markdown link to this file</small>
      <code>[{data.title}](#w/{w.wid}/note/{server.id})</code>
    </details>
    {data.language && <Section name="Manual execution">
      <p>Export and inspect the file. Run trusted code in your own terminal and record the result here.</p>
      <pre>
        {data.language === 'python' ? 'python3 exercise.py' : data.language === 'c' ? 'cc exercise.c -o exercise && ./exercise' : 'c++ exercise.cpp -o exercise && ./exercise'}
      </pre>
      <small>Save the export as exercise.{data.language === 'python' ? 'py' : data.language} for this command.</small>
      <label>Standard input<textarea value={runIn} maxLength={600} onChange={e => stdin(e.target.value)} /></label>
      <label>Observed output or error<textarea value={runOut} onChange={e => stdout(e.target.value)} /></label>
      <button
        onClick={async () => {
          await api(path + '/runs', 'POST', { stdin: runIn, stdout: runOut });
          bump(n => n + 1);
          stdout('');
        }}
        disabled={!runOut}>Record manual run</button>
      <button
        onClick={() => action('Explain this observed output and suggest a debugging step: ' + runOut.slice(0, 1500), 'Programming tutor')}>Explain output</button>
      {runs.value?.map(r => <details key={r.id}><summary>{r.created_at} · manual run</summary><pre>{r.stdin}{'\n'}{r.stdout}</pre></details>)}
    </Section>}
  </>;
}

export function Library() {
  const w = useW(),
    [filter, search] = useState(''),
    [folder, setFolder] = useState(''),
    [tags, setTags] = useState(''),
    [busy, setBusy] = useState(false),
    file = useRef<HTMLInputElement>(null);
  const add = () => w.form({
    title: 'Save a link',
    submit: 'Save resource',
    fields: [
      { name: 'title', label: 'Title', required: true },
      { name: 'url', label: 'URL', type: 'url', required: true },
      { name: 'kind', label: 'Type', options: ['Website', 'Video'] },
      { name: 'body', label: 'Notes or available transcript', type: 'textarea' },
      { name: 'folder', label: 'Folder', value: folder },
      { name: 'tags', label: 'Tags', value: tags }
    ],
    save: async (v) => {
      const r = await api(w.base + '/links', 'POST', v);
      w.reload();
      w.open({ kind: 'resource', id: r.id, title: v.title });
    }
  });
  return <>
    <Title eyebrow={w.data.workspace.name} title="Resource library">
      <button onClick={add}>＋ Link</button>
      <button className="primary" disabled={busy} onClick={() => file.current?.click()}>
        {busy ? 'Importing…' : '↑ Import file'}
      </button>
    </Title>
    <input
      type="file"
      hidden
      ref={file}
      accept=".pdf,.md,.txt,.png,.jpg,.jpeg,.webp,.csv,.json,.py,.c,.h,.cpp,.hpp"
      onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f)
          return;
        setBusy(true);
        try {
          const qs = new URLSearchParams({ name: f.name, folder, tags });
          const r = await fetch('/api' + w.base + '/files?' + qs, { method: 'POST', headers: { 'X-StudyFlow': 'local' }, body: f });
          const v = await r.json();
          if (!r.ok)
            throw Error(v.detail);
          w.reload();
          w.open({ kind: 'resource', id: v.id, title: f.name });
        }
        catch (e) {
          w.error(e);
        }
        finally {
          setBusy(false);
        }
      }} />
    <div className="toolbar">
      <input aria-label="Filter resources" placeholder="Filter resources…" value={filter} onChange={e => search(e.target.value)} />
      <details>
        <summary>Import details</summary>
        <label>Folder<input value={folder} onChange={e => setFolder(e.target.value)} /></label>
        <label>Tags<input value={tags} onChange={e => setTags(e.target.value)} /></label>
      </details>
    </div>
    {w.data.resources.filter((r: Row) => [r.title, r.folder, r.tags].join(' ').toLowerCase().includes(filter.toLowerCase())).map((r: Row) => <Item
      key={r.id}
      icon="library"
      title={r.title}
      detail={[r.kind, r.folder, r.tags].filter(Boolean).join(' · ')}
      click={() => w.open({ kind: 'resource', id: r.id, title: r.title })} />)}
    {!w.data.resources.length && <Empty>Import a course file or save a link to begin your library.</Empty>}
  </>;
}

export function Reader({ id, jump }: {
  id: number;
  jump?: {chunkId: number};
}) {
  const w = useW(),
    { value: r, error } = useData(w.base + '/resources/' + id, w.tick),
    anchorKey = 'reader.v1.' + w.wid + '.' + id,
    [anchor, setAnchor] = useState(() => stored(anchorKey, 0)),
    [fit, setFit] = useState('FitH'),
    [selected, setSelected] = useState(''),
    pos = Math.max(0, r?.chunks.findIndex((part: Row) => part.id === anchor) ?? 0),
    [stamp, time] = useState(''),
    chunk = r?.chunks[pos],
    { value: c } = useData(chunk ? w.base + '/chunks/' + chunk.id : '', w.tick);
  useEffect(() => {
    if (jump?.chunkId) { setAnchor(jump.chunkId); persist(anchorKey, jump.chunkId); }
  }, [jump, anchorKey]);
  const scope = { resource_id: id, ...(chunk ? { chunk_id: chunk.id, page: chunk.page } : {}) };
  useEffect(() => { setSelected(''); w.select(scope); }, [id, chunk?.id]);
  const pick = (index: number) => {
    const key = r?.chunks[index]?.id;
    if (key) { setAnchor(key); persist(anchorKey, key); }
  };
  const capture = (event: React.SyntheticEvent<HTMLElement>) => {
    const range = window.getSelection();
    const el = event.currentTarget;
    const text = el.contains(range?.anchorNode || null) && el.contains(range?.focusNode || null) ? range?.toString().trim().slice(0, 2400) || '' : '';
    setSelected(text);
    w.select({ ...scope, selected: text });
  };
  const [pageText, showText] = useState(''), [fetching, loadPage] = useState(false);
  if (!r)
    return <Empty>{error || 'Opening resource…'}</Empty>;
  const file = '/api' + w.base + '/resources/' + id + '/file';
  const edit = () => w.form({
    title: 'Resource details',
    submit: 'Save details',
    fields: [
      { name: 'title', label: 'Title', value: r.title, required: true },
      { name: 'folder', label: 'Folder', value: r.folder },
      { name: 'tags', label: 'Tags', value: r.tags },
      ...(['Website', 'Video'].includes(r.kind) ? [{ name: 'body', label: 'Notes or available transcript', type: 'textarea', value: r.body }] : [])
    ],
    save: async (v) => {
      await api(w.base + '/resources/' + id, 'PATCH', v);
      w.reload();
    }
  });
  return <>
    <Title eyebrow={[r.kind.toUpperCase(), r.folder, r.tags].filter(Boolean).join(' / ')} title={r.title}>
      <button onClick={edit}>Details</button>
      <button onClick={() => makeNote(w, { resource_id: id, anchor: chunk ? 'Page ' + chunk.page : stamp })}>＋ Linked note</button>
    </Title>
    {r.kind === 'Website' && <>
      <button
        disabled={fetching}
        onClick={async () => {
          loadPage(true);
          try {
            const result = await api(w.base + '/resources/' + id + '/read-public', 'POST');
            showText(result.text);
          }
          finally {
            loadPage(false);
          }
        }}>
        {fetching ? 'Reading public page…' : 'Read public page'}
      </button>
      {pageText && <details open>
        <summary>Extracted page text</summary>
        <pre>{pageText}</pre>
        <button onClick={() => makeNote(w, { resource_id: id, body: pageText })}>Save as linked note</button>
      </details>}
    </>}
    {r.url && <p><a href={r.url} target="_blank" rel="noreferrer">Open original resource ↗</a></p>}
    {r.kind === 'Video' && <label>Timestamp for linked note<input placeholder="12:30" value={stamp} onChange={e => time(e.target.value)} /></label>}
    {(r.chunks.length > 0 || (r.kind === 'pdf' && r.has_file)) && <div className="reader-tools">
      {r.chunks.length > 0 && <label className="excerpt-picker">Page and excerpt<select value={pos} onChange={e => pick(+e.target.value)}>
        {r.chunks.map((part: Row, i: number) => <option key={part.id} value={i}>Page {part.page} · excerpt {i + 1} of {r.chunks.length}</option>)}
      </select></label>}
      {r.kind === 'pdf' && r.has_file && <label>Page fit<select value={fit} onChange={e => setFit(e.target.value)}><option value="FitH">Fit width</option><option value="Fit">Fit page</option></select></label>}
    </div>}
    {r.kind === 'pdf' && r.has_file && <div className="reader-stage"><iframe key={String(chunk?.page) + fit} title="PDF reader" src={file + '#page=' + (chunk?.page || 1) + '&view=' + fit} className="pdf" /></div>}
    {r.kind === 'pdf' && !r.chunks.length && <p className="warning">This PDF has no extracted passages. Page explanations require selectable text.</p>}
    {r.mime?.startsWith('image/') && <>
      <img className="readerimage" src={file} alt={r.title} />
      <label>Annotation location<input placeholder="e.g. upper left diagram" value={stamp} onChange={e => time(e.target.value)} /></label>
    </>}
    {r.chunks.length > 0 && <>
      <Section name={'Extracted text · page ' + chunk.page}>
        <pre className="excerpt" dir="auto" tabIndex={0} onMouseUp={capture} onKeyUp={capture} onTouchEnd={capture}>{c?.content}</pre>
        <div className="toolbar context-actions">
          <button disabled={!c} onClick={() => { w.select({...scope, selected}); w.ask(selected ? 'Explain the selected passage.' : 'Explain this source excerpt.', 'Research assistant'); }}>{selected ? 'Explain selection' : 'Explain excerpt'}</button>
          <button disabled={!c} onClick={() => w.job({ kind: 'document', chunk_id: chunk.id })}>Analyze excerpt</button>
          {selected && <button onClick={() => makeNote(w, { resource_id: id, anchor: 'Page ' + chunk.page, body: selected })}>Save selection to note</button>}
        </div>
      </Section>
      {c?.analysis && <Markdown text={JSON.parse(c.analysis).summary} />}
    </>}
    {r.table ? <div className="scroll">
      <table>
        <tbody>
          {r.table.slice(0, 101).map((row: string[], i: number) => <tr key={i}>{row.map((s, j) => <td key={j}>{s}</td>)}</tr>)}
        </tbody>
      </table>
      <button onClick={() => w.open({ kind: 'Visualizations', title: 'Visualizations' })}>Explore dataset →</button>
    </div> : r.body && <Markdown
      text={r.body}
      language={({ py: 'python', c: 'c', cpp: 'cpp', h: 'c', hpp: 'cpp', json: 'json' } as Record<string, string>)[r.kind]} />}
    {w.data.notes.filter((n: Row) => n.resource_id === id).map((n: Row) => <Item
      key={n.id}
      title={n.title}
      icon={fileIdentity(n).icon}
      detail={[fileIdentity(n).label, n.anchor].filter(Boolean).join(' / ')}
      click={() => w.open({ kind: 'note', id: n.id, title: n.title })} />)}
  </>;
}
