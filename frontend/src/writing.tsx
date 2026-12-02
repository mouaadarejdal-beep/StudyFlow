import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { api, fileIdentity, download, persist, Row, stored } from './core';
import type { NoteDraftStore, NoteRecord } from './noteDrafts';
import { uploadLocal, type FileView } from './subjectClient';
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
  const w = useW(), r = useData<NoteRecord>(w.base + '/notes/' + id, w.tick);
  if (r.value?.file_missing && r.value.file_id) {
    const note = r.value;
    return <Empty>{note.file_path}<p>This note's file is missing. Its recovery draft is kept in this browser.</p>
      <button onClick={() => w.open({ kind: 'file', id: note.file_id, title: note.title })}>Relink note file</button>
    </Empty>;
  }
  return r.value && w.drafts ? <Editor key={w.wid + ':' + id} server={r.value} drafts={w.drafts} /> : <Empty>{r.error || 'Opening file…'}</Empty>;
}

function Editor({ server, drafts }: {
  server: NoteRecord;
  drafts: NoteDraftStore;
}) {
  const w = useW(),
    path = w.base + '/notes/' + server.id,
    session = useMemo(() => drafts.open(path, server, w.reload), [drafts, path]),
    { note: data, status, dirty, conflict, error } = useSyncExternalStore(session.subscribe, session.snapshot),
    [mode, view] = useState('Edit'),
    [runIn, stdin] = useState(''),
    [runOut, stdout] = useState(''),
    [seq, bump] = useState(0);
  const selection = useRef(''), editor = useRef<HTMLTextAreaElement>(null);
  const runs = useData<Row[]>(data.language ? path + '/runs' : '', seq);
  const source = useData<(FileView & { file_id: number; label: string }) | null>(w.version === 4 ? path + '/source' : '', w.tick);
  const recovery = dirty ? [] : drafts.list(path).filter(item => item.key !== session.key);
  const busy = status === 'Saving…' || status === 'Saving copy…';
  useEffect(() => { w.select({ note_id: server.id }); }, []);
  useEffect(() => { session.setSaved(server); }, [server, session]);
  const action = (prompt: string, role = 'Tutor', propose = false) => {
    const el = editor.current;
    const selected = el ? el.value.slice(el.selectionStart, el.selectionEnd).slice(0, 2400) : selection.current;
    w.select({ note_id: server.id, selected });
    w.ask(prompt, role, propose);
  };
  return <>
    <Title eyebrow={data.file_path || (data.language ? 'Code laboratory' : data.folder || 'Notebook')} title={data.title}>
      {source.value && <button onClick={() => {
        const anchor = source.value!;
        w.setFileView?.(anchor.file_id, { page: anchor.page, region: anchor.region });
        w.open({ kind: 'file', id: anchor.file_id, title: 'Source page ' + anchor.label });
      }}>Open source page {source.value.label}</button>}
      <button onClick={() => download(data.language ? data.title : data.title + '.md', data.body)}>Export</button>
    </Title>
    <div className="toolbar">
      {['Edit', 'Preview'].map(t => <button className={t === mode ? 'active' : ''} key={t} onClick={() => view(t)}>{t}</button>)}
      <small role="status" data-saved={!dirty} className={error ? 'err' : 'editor-save'}>{status}</small>
    </div>
    {recovery.length > 0 && <Section name="Recoverable drafts">
      {recovery.map(item => <Item key={item.key} icon="note" title={item.note.title}
        detail={'Base revision ' + item.note.version + ' · ' + item.note.updated_at}
        aria-label={'Review draft of ' + item.note.title} click={() => session.review(item, server)} end="Review draft" />)}
    </Section>}
    {error && <p className="warning" role="status">{error}</p>}
    {conflict && <Section name="Resolve revision conflict">
      <details><summary>Saved revision {conflict.version} · {conflict.title}</summary><pre>{conflict.body}</pre></details>
      <div className="toolbar wrap">
        <button disabled={busy} onClick={() => void session.keepBoth()}>Keep both versions</button>
        <button disabled={busy} onClick={() => {
          if (confirm('Replace the saved revision with this draft?')) void session.flush(true);
        }}>Replace saved revision</button>
        <button disabled={busy} onClick={() => {
          if (confirm('Use the saved revision and dismiss this draft?')) session.useSaved();
        }}>Use saved revision</button>
      </div>
    </Section>}
    {dirty && <div className="toolbar wrap">
      {!conflict && <button disabled={busy} onClick={() => void session.flush()}>{error ? 'Retry save' : 'Save draft'}</button>}
      <button onClick={() => download(data.language ? data.title : data.title + '.md', data.body)}>Download draft</button>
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
      onChange={e => session.update({ body: e.target.value })}
      onPaste={event => {
        if (w.version !== 4 || data.language) return;
        const image = Array.from(event.clipboardData.files).find(file => /image\/(png|jpeg|webp)/.test(file.type));
        if (!image) return;
        event.preventDefault();
        if (!server.file_id) {
          w.error('Attach a subject folder before pasting an image.');
          return;
        }
        const start = event.currentTarget.selectionStart, end = event.currentTarget.selectionEnd;
        const previous = session.snapshot().note.body;
        void uploadLocal<{ markdown: string }>(path + '/assets', image).then(asset => {
          const current = session.snapshot().note.body;
          const value = '\n\n' + asset.markdown + '\n\n';
          session.update({ body: current === previous ? current.slice(0, start) + value + current.slice(end) : current + value });
        }).catch(w.error);
      }}
      onSelect={e => {
        const el = e.currentTarget;
        selection.current = el.value.slice(el.selectionStart, el.selectionEnd).slice(0, 2400);
        w.select({ note_id: server.id, selected: selection.current });
      }} /> : <Markdown text={data.body} language={data.language} subject={w.version === 4 ? w.wid : undefined} />}
    <div className="toolbar wrap">
      <button onClick={() => action(data.language ? 'Explain this code.' : 'Explain the selected passage or current note.', data.language ? 'Programming tutor' : 'Tutor')}>Explain selection</button>
      <button onClick={() => action('Summarize this material.', 'Research assistant')}>Summarize</button>
      <button onClick={() => action('Restructure this text as a clearer draft note.', 'Knowledge organizer', true)}>Draft revision</button>
      <button onClick={() => action('Create flashcards from this material.', 'Knowledge organizer', true)}>Draft flashcards</button>
    </div>
    <details>
      <summary>File details and links</summary>
      <div className="fields">
        {(['title', 'folder', 'tags', 'anchor'] as const).map(k => <label key={k}>{k}<input value={data[k]} onChange={e => session.update({ [k]: e.target.value })} /></label>)}
        <label>Linked concept<select value={data.concept_id || ''} onChange={e => session.update({ concept_id: +e.target.value || null })}>
          <option value="">None</option>
          {w.data.concepts.map((c: Row) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select></label>
        <label>Linked resource<select value={data.resource_id || ''} onChange={e => session.update({ resource_id: +e.target.value || null })}>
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
      {r.local_file_id && <button onClick={() => w.open({ kind: 'file', id: r.local_file_id, title: r.title })}>Open subject file</button>}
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
