import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Icon, Overlay, type Glyph } from './ui';
import { api, Row, Tab } from './core';
import type { NoteDraftStore } from './noteDrafts';
import type { FileView } from './subjectClient';

export type Field = {
  name: string;
  label: string;
  type?: string;
  options?: (string | [
    string,
    string
  ])[];
  value?: string;
  required?: boolean;
  min?: number;
  max?: number;
};

export type Dialog = {
  title: string;
  fields: Field[];
  submit: string;
  save: (v: Record<string, string>) => Promise<void>;
};

export type Workspace = {
  wid: number;
  base: string;
  data: Row;
  tick: number;
  version?: number;
  drafts?: NoteDraftStore;
  fileViews?: Record<number, FileView>;
  setFileView?: (id: number, view: FileView) => void;
  task?: number | null;
  setTask?: (id: number | null) => void;
  reload: () => void;
  open: (tab: Tab, wid?: number, chunkId?: number) => void;
  form: (d: Dialog) => void;
  error: (e: unknown) => void;
  job: (p: Row) => Promise<void>;
  select: (ctx: Row) => void;
  ask: (prompt: string, role?: string, proposal?: boolean) => void;
};
export const Ctx = createContext<Workspace>(null!);
export const useW = () => useContext(Ctx);

export function useData<T = Row>(path: string, tick = 0) {
  const [data, set] = useState<{
    path: string;
    v: T;
  } | null>(null),
    [err, fail] = useState('');
  useEffect(() => {
    let active = true;
    fail('');
    if (path)
      api<T>(path).then(v => active && set({ path, v })).catch(e => active && fail(e.message));
    return () => { active = false; };
  }, [path, tick]);
  return { value: data?.path === path ? data.v : undefined, error: err };
}

export function Markdown({ text, language = '', subject }: {
  text: string;
  language?: string;
  subject?: number;
}) {
  const [html, set] = useState(''), host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    api('/preview?language=' + encodeURIComponent(language) + (subject ? '&wid=' + subject : ''), 'POST', text)
      .then(v => active && set(v.html)).catch(() => active && set(''));
    return () => { active = false; };
  }, [text, language, subject]);
  useEffect(() => {
    let live = true;
    const nodes = host.current?.querySelectorAll('.tex');
    if (nodes?.length)
      import('./vendor/katex/katex-2QPRZ6FZ.js').then(k => {
        if (live)
          nodes.forEach(el => k.render(el.textContent || '', el, {
            output: 'mathml',
            displayMode: el.classList.contains('display'),
            throwOnError: false,
            trust: false,
            maxExpand: 500
          }));
      });
    return () => { live = false; };
  }, [html]);
  return html ? <div ref={host} dir="auto" className="markdown" dangerouslySetInnerHTML={{ __html: html }} /> : <pre>{text}</pre>;
}

export function Title({ eyebrow, title, children }: {
  eyebrow?: string;
  title: string;
  children?: React.ReactNode;
}) {
  return <header className="pagehead">
    <div>{eyebrow && <small>{eyebrow}</small>}<h1 dir="auto">{title.split(/(?<=_)/).map((part, i) => <React.Fragment key={i}>{i > 0 && <wbr/>}{part}</React.Fragment>)}</h1></div>
    <div className="actions">{children}</div>
  </header>;
}

export function Empty({ children }: {
  children: React.ReactNode;
}) { return <div className="empty">{children}</div>; }

export function Section({ name, children }: {
  name: string;
  children: React.ReactNode;
}) { return <section><h2>{name}</h2>{children}</section>; }

export function Item({ icon, title, detail, end, click, ...props }: {
  icon: Glyph | number;
  title: string;
  detail?: string;
  end?: string;
  click: () => void;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className="item" title={title} onClick={click} {...props}>
    <span className="fileicon" aria-hidden="true">{typeof icon === 'number' ? String(icon).padStart(2, '0') : <Icon name={icon}/>}</span>
    <span><b dir="auto">{title}</b>{detail && <small>{detail}</small>}</span>
    <em>{end || '›'}</em>
  </button>;
}

export function FormDialog({ dialog, close }: {
  dialog: Dialog;
  close: () => void;
}) {
  const [busy, setBusy] = useState(false), [error, fail] = useState('');
  return <Overlay title={dialog.title} close={close}>
    <form
      className="modal"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        fail('');
        try {
          await dialog.save(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>);
          close();
        }
        catch (e) {
          fail(String(e));
        }
        finally {
          setBusy(false);
        }
      }}>
      <header><h2>{dialog.title}</h2><button type="button" onClick={close} aria-label="Close">×</button></header>
      {dialog.fields.map((f, i) => <label key={f.name}>
        {f.label}
        {f.options ? <select name={f.name} defaultValue={f.value}>
          {f.options.map(o => {
            const [v, t] = Array.isArray(o) ? o : [o, o];
            return <option key={v} value={v}>{t}</option>;
          })}
        </select> : f.type === 'textarea' ? <textarea name={f.name} required={f.required} defaultValue={f.value} /> : <input
          autoFocus={i === 0}
          name={f.name}
          type={f.type || 'text'}
          required={f.required}
          defaultValue={f.value}
          min={f.min}
          max={f.max} />}
      </label>)}
      {error && <p className="err">{error}</p>}
      <footer>
        <button type="button" onClick={close}>Cancel</button>
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : dialog.submit}</button>
      </footer>
    </form>
  </Overlay>;
}

export function makeNote(w: Workspace, attrs: Row = {}, code = false) {
  w.form({
    title: code ? 'New code file' : 'New note',
    submit: 'Create',
    fields: [
      { name: 'title', label: code ? 'Filename' : 'Title', required: true },
      ...(w.version === 4 && !code && attrs.body === undefined ? [{ name: 'body', label: 'Note', type: 'textarea' as const }] : []),
      ...(code ? [{ name: 'language', label: 'Language', options: ['python', 'c', 'cpp'] }] : []),
      { name: 'folder', label: 'Folder' },
      { name: 'tags', label: 'Tags' }
    ],
    save: async (v) => {
      const r = await api(w.base + '/notes', 'POST', { ...v, ...attrs });
      w.reload();
      w.open({ kind: 'note', id: r.id, title: v.title });
    }
  });
}

export function newTask(w: Workspace, t?: Row) {
  w.form({
    title: t ? 'Edit task' : 'New task',
    submit: 'Save task',
    fields: [
      { name: 'title', label: 'Task', value: t?.title, required: true },
      { name: 'due', label: 'Deadline', type: 'date', value: t?.due },
      { name: 'priority', label: 'Priority', options: ['Normal', 'High', 'Low'], value: t?.priority }
    ],
    save: async (v) => {
      await api(w.base + '/tasks' + (t ? '/' + t.id : ''), t ? 'PUT' : 'POST', { ...v, due: v.due || null, done: !!t?.done });
      w.reload();
    }
  });
}

export function newModule(w: Workspace) {
  const label = w.version === 4 ? 'chapter' : 'module';
  w.form({
    title: 'New ' + label,
    submit: 'Add ' + label,
    fields: [{ name: 'title', label: label[0].toUpperCase() + label.slice(1) + ' name', required: true }],
    save: async (v) => {
      await api(w.base + '/modules', 'POST', v);
      w.reload();
      w.open({ kind: 'Learning path', title: 'Learning path' });
    }
  });
}
