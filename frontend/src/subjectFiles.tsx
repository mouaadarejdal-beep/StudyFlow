import { useRef, useState, type PointerEvent } from 'react';
import { api, type Row } from './core';
import { Empty, Item, Markdown, Section, Title, useData, useW } from './shared';
import { uploadLocal, type DiskFile, type FileView, type Region } from './subjectClient';
import { NoteEditor } from './writing';

type Folder = { path: string; pending: number; available: boolean };
type Entry = { path: string; name: string; directory: boolean; id: number | null; kind: string };
const relative = (folder: string, name: string) => folder ? folder + '/' + name : name;
const tab = (file: DiskFile) => ({ kind: 'file', title: file.title || file.path.split('/').at(-1)!, id: file.id });
const firstPage: FileView = { page: 1 };

export function SubjectHome({ subjects, enter, create }: {
  subjects: Row[]; enter: (id: number) => void; create: () => void;
}) {
  const active = subjects.filter(subject => !subject.archived);
  return <>
    <Title title="University subjects"><button className="primary" onClick={create}>＋ Subject</button></Title>
    {!active.length && <Empty>Create a subject to start your study workspace.</Empty>}
    {active.map(subject => {
      const minutes = Math.floor(subject.study_seconds / 60);
      const activity = subject.activity ? new Date(subject.activity.replace(' ', 'T') + 'Z').toLocaleString() : 'No activity yet';
      return <Item key={subject.id} title={subject.name} icon="learning"
        detail={activity + ' · ' + minutes + ' min studied' + (subject.attached ? '' : ' · Choose a folder')}
        click={() => enter(subject.id)} />;
    })}
  </>;
}

export function SubjectFiles() {
  const w = useW(), [folder, setFolder] = useState(''), [busy, setBusy] = useState(false);
  const root = useData<Folder | null>(w.base + '/subject-folder', w.tick);
  const list = useData<{ entries: Entry[]; limited: boolean }>(root.value?.available ? w.base + '/disk?folder=' + encodeURIComponent(folder) : '', w.tick);
  const enter = (file: DiskFile) => { w.open(tab(file)); w.reload(); };
  const browse = async (item: Entry) => {
    if (item.directory) {
      setFolder(item.path);
      return;
    }
    try {
      enter(await api<DiskFile>(w.base + '/disk/open', 'POST', { path: item.path }));
    } catch (error) {
      w.error(error);
    }
  };
  const attach = (create: boolean, restore = false) => w.form({
    title: restore ? 'Relink subject folder' : create ? 'Create subject folder' : 'Attach existing subject folder',
    submit: restore ? 'Relink folder' : create ? 'Create folder' : 'Attach folder',
    fields: [{ name: 'path', label: 'Absolute Fedora folder path', required: true }],
    save: async values => {
      try {
        await api(w.base + '/subject-folder', 'PUT', { path: values.path, create, restore });
        setFolder('');
      } finally {
        w.reload();
      }
    },
  });
  const rename = (item: Entry) => w.form({
    title: item.directory ? 'Move folder' : 'Rename or move file',
    submit: item.directory ? 'Move folder' : 'Move file',
    fields: [{ name: 'path', label: 'New path inside subject', value: item.path, required: true }],
    save: async values => {
      if (item.directory) {
        await api(w.base + '/disk/folders/move', 'POST', { before: item.path, path: values.path });
      } else {
        const file = item.id ? { id: item.id } : await api(w.base + '/disk/open', 'POST', { path: item.path });
        await api(w.base + '/disk/' + file.id, 'PATCH', { path: values.path });
      }
      w.reload();
    },
  });
  const create = (kind: 'folders' | 'files') => w.form({
    title: kind === 'folders' ? 'New folder' : 'New file',
    submit: 'Create',
    fields: [{ name: 'path', label: kind === 'folders' ? 'Folder name' : 'Filename with extension', required: true }],
    save: async values => {
      const path = relative(folder, values.path);
      const result = await api<DiskFile>(w.base + '/disk/' + kind, 'POST', { path });
      if (kind === 'files') enter(result);
      else w.reload();
    },
  });
  async function importFiles(files: FileList | File[]) {
    if (busy) return;
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        await uploadLocal(w.base + '/disk/import?folder=' + encodeURIComponent(folder) + '&name=' + encodeURIComponent(file.name), file);
      }
    } catch (error) {
      w.error(error);
    } finally {
      setBusy(false);
      w.reload();
    }
  }
  return <>
    <Title title="Subject files" eyebrow={w.data.workspace.name}>
      <button onClick={w.reload}>Refresh files</button>
    </Title>
    {root.error && <Empty>{root.error}</Empty>}
    {root.value === null && <Section name="Choose a Fedora folder">
      <div className="toolbar wrap">
        <button className="primary" onClick={() => attach(false)}>Attach existing folder</button>
        <button onClick={() => attach(true)}>Create a folder</button>
      </div>
    </Section>}
    {root.value && !root.value.available && <Empty>{root.value.path}<p>The subject folder moved or was restored from a backup.</p>
      <button onClick={() => attach(false, true)}>Relink subject folder</button>
    </Empty>}
    {root.value?.available && <>
      <p className="mono">{relative(root.value.path, folder)}</p>
      {!!root.value.pending && <p className="warning" role="status">{root.value.pending} files await migration. <button onClick={async () => {
        try {
          await api(w.base + '/subject-folder', 'PUT', { path: root.value!.path });
        } finally {
          w.reload();
        }
      }}>Retry migration</button></p>}
      <div className="toolbar wrap">
        {folder && <button onClick={() => setFolder(folder.split('/').slice(0, -1).join('/'))}>Parent folder</button>}
        <button onClick={() => create('folders')}>New folder</button>
        <button onClick={() => create('files')}>New file</button>
        <label>Import files <input aria-label="Import subject files" type="file" multiple disabled={busy} onChange={event => {
          const files = Array.from(event.target.files || []);
          event.target.value = '';
          void importFiles(files);
        }} /></label>
      </div>
      <section className="subject-drop" aria-label="Subject file listing"
        onDragOver={event => event.preventDefault()} onDrop={event => {
          event.preventDefault();
          void importFiles(event.dataTransfer.files);
        }}>
        <small>{busy ? 'Importing files…' : 'Drop files here to import into this folder.'}</small>
        {list.error && <p className="err" role="status">{list.error}</p>}
        {list.value?.entries.map(item => <div key={item.path} className="subject-file-row">
          <Item icon={item.directory ? 'explorer' : item.kind === 'py' ? 'code' : 'note'}
            title={item.name} click={() => void browse(item)} />
          <button aria-label={'Move ' + item.name} onClick={() => rename(item)}>Move</button>
        </div>)}
        {list.value?.limited && <p>Showing the first 2,000 entries. Organize large folders in Dolphin.</p>}
        {list.value && !list.value.entries.length && <p>This folder is empty.</p>}
      </section>
    </>}
  </>;
}

export function DiskViewer({ id }: { id: number }) {
  const w = useW(), path = w.base + '/disk/' + id;
  const file = useData<DiskFile>(path, w.tick);
  if (!file.value) return <Empty>{file.error || 'Opening local file…'}</Empty>;
  const entry = file.value;
  const move = () => w.form({
    title: entry.missing ? 'Relink missing file' : 'Rename or move file',
    submit: entry.missing ? 'Relink' : 'Move file',
    fields: [{ name: 'path', label: 'Path inside subject', value: entry.path, required: true }],
    save: async values => {
      await api(path, 'PATCH', { path: values.path, relink: !!entry.missing });
      w.reload();
    },
  });
  const openSystem = async () => {
    try {
      await api(path + '/system-open', 'POST');
    } catch (error) {
      w.error(error);
    }
  };
  if (entry.missing) return <>
    <Title title={entry.title} eyebrow="Missing file" />
    <Empty>{entry.path}<p>Choose its new path inside this subject to restore links.</p>
      <div className="toolbar wrap"><button className="primary" onClick={move}>Relink file</button>
        <button onClick={() => w.open({ kind: 'Subject files', title: 'Subject files' })}>Continue to subject files</button></div>
    </Empty>
  </>;
  if (entry.note_id) return <>
    <div className="toolbar wrap"><small>{entry.path}</small><button onClick={move}>Rename or move file</button>
      <button onClick={() => void openSystem()}>Open in Fedora</button></div>
    <NoteEditor id={entry.note_id} />
  </>;
  return <>
    <Title title={entry.title} eyebrow={entry.path}>
      <button onClick={move}>Rename or move file</button>
      <button onClick={() => void openSystem()}>Open in Fedora</button>
    </Title>
    {entry.kind === 'image' ? <img className="subject-image" src={'/api' + path + '/content?t=' + w.tick} alt={entry.title} />
      : entry.kind === 'other' ? <Empty>Open this file with its associated Fedora application.</Empty>
      : <FilePreview file={entry} path={path} />}
  </>;
}

function FilePreview({ file, path }: { file: DiskFile; path: string }) {
  const w = useW(), view = w.fileViews?.[file.id] || firstPage;
  const preview = useData(path + '/preview?page=' + view.page, w.tick);
  if (!preview.value) return <Empty>{preview.error || 'Loading file preview…'}
    {preview.error && view.page > 1 && <button onClick={() => w.setFileView?.(file.id, firstPage)}>First page</button>}</Empty>;
  const item = preview.value;
  if (item.kind === 'pdf') return <PdfPage key={view.page} file={file} path={path} view={view} info={item} />;
  return <>
    {item.truncated && <p className="lead">Showing a bounded preview. The full file stays in the subject folder.</p>}
    {item.kind === 'csv' ? <div className="subject-table"><table><tbody>{item.table.map((row: string[], index: number) =>
      <tr key={index}>{row.map((cell, column) => index === 0 ? <th key={column} scope="col">{cell}</th> : <td key={column}>{cell}</td>)}</tr>
    )}</tbody></table></div>
      : item.kind === 'md' ? <Markdown text={item.text} subject={w.wid} /> : <pre>{item.text}</pre>}
  </>;
}

function PdfPage({ file, path, view, info }: { file: DiskFile; path: string; view: FileView; info: Row }) {
  const w = useW();
  const point = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<Region | null>(null), [speech, setSpeech] = useState(''), [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const region = drag || view.region;
  const position = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const bound = (n: number) => Math.min(1, Math.max(0, n));
    return { x: bound((event.clientX - box.left) / box.width), y: bound((event.clientY - box.top) / box.height) };
  };
  const rectangle = (event: PointerEvent<HTMLDivElement>) => {
    if (!point.current) return null;
    const from = point.current, to = position(event);
    return { x0: Math.min(from.x, to.x), y0: Math.min(from.y, to.y), x1: Math.max(from.x, to.x), y1: Math.max(from.y, to.y) };
  };
  const choose = (page: number) => w.setFileView?.(file.id, { page: Math.min(info.pages, Math.max(1, page)) });
  const annotation = async () => {
    setBusy(true);
    try {
      const note = await api(w.base + '/disk/' + file.id + '/annotations', 'POST', { ...view, text: picked || speech });
      w.reload();
      w.open({ kind: 'note', id: note.id, title: note.title });
    } catch (error) {
      w.error(error);
    } finally {
      setBusy(false);
    }
  };
  return <>
    <div className="toolbar wrap">
      <button onClick={() => choose(view.page - 1)} disabled={view.page <= 1}>Previous page</button>
      <label>Page <input key={view.page} aria-label="Physical page" type="number" min={1} max={info.pages} defaultValue={view.page} onChange={event => {
        if (event.target.value && event.target.validity.valid) choose(+event.target.value);
      }} /></label>
      <small>of {info.pages} · Printed label {info.label}</small>
      <button onClick={() => choose(view.page + 1)} disabled={view.page >= info.pages}>Next page</button>
    </div>
    <p>Drag on the page to select a region, or select text below.</p>
    <div className="subject-pdf" aria-label="PDF region selection"
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        point.current = position(event);
      }}
      onPointerMove={event => setDrag(rectangle(event))}
      onPointerCancel={() => { point.current = null; setDrag(null); }}
      onPointerUp={event => {
        const selected = rectangle(event);
        point.current = null;
        setDrag(null);
        if (selected && selected.x1 - selected.x0 >= 0.001 && selected.y1 - selected.y0 >= 0.001) {
          setSpeech('');
          setPicked('');
          w.setFileView?.(file.id, { page: view.page, region: selected });
        }
      }}>
      <img draggable={false} src={'/api' + path + '/pages/' + view.page + '?t=' + w.tick} alt={'PDF page ' + view.page} />
      {region && <div className="subject-region" style={{
        left: region.x0 * 100 + '%', top: region.y0 * 100 + '%',
        width: (region.x1 - region.x0) * 100 + '%', height: (region.y1 - region.y0) * 100 + '%',
      }} />}
    </div>
    <div className="toolbar wrap">
      <button disabled={busy} onClick={() => void annotation()}>Create note from {view.region ? 'region' : picked ? 'selection' : 'page'}</button>
      {view.region && <button onClick={() => { setSpeech(''); w.setFileView?.(file.id, { page: view.page }); }}>Clear region</button>}
      {info.ocr && <button disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          const result = await api(path + '/ocr', 'POST', view);
          setSpeech(result.text || ''); setPicked('');
          if (!result.text?.trim()) w.error('OCR could not read this selection. You can save the crop.');
        } catch (error) { w.error(error); } finally { setBusy(false); }
      }}>Read with local OCR</button>}
    </div>
    <Section name="Page text">
      {speech || info.text ? <pre className="excerpt" onMouseUp={event => {
        const selection = window.getSelection();
        const text = event.currentTarget.contains(selection?.anchorNode || null) && event.currentTarget.contains(selection?.focusNode || null)
          ? selection?.toString().slice(0, 12000) || '' : '';
        setPicked(text);
        if (text) w.select({ selected: text.slice(0, 2400) });
      }}>{speech || info.text}</pre> : <Empty>No readable text. {info.ocr ? 'Try local OCR or save a selected crop.' : 'Save a selected crop and type your note. Local OCR requires Tesseract.'}</Empty>}
      {(picked || speech || info.text) && <button onClick={() => {
        w.select({ selected: (picked || speech || info.text).slice(0, 2400) });
        w.ask('Explain this PDF excerpt.');
      }}>Ask about excerpt</button>}
    </Section>
  </>;
}
