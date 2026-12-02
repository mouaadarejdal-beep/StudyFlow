import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { api, companionAnswer, fileIdentity, openTab, persist, Row, stored, Tab, tabKey } from './core';
import { Ctx, Dialog, Empty, FormDialog, Item, makeNote, Markdown, newModule, newTask, Section, Title, useData, useW, Workspace } from './shared';
import { Notebook, NoteEditor, Library, Reader } from './writing';
import { NoteDraftStore, type StorageScope } from './noteDrafts';
import { DiskViewer, SubjectFiles, SubjectHome } from './subjectFiles';
import { readSubjectResume, saveSubjectResume, type FileView, type SubjectResume } from './subjectClient';
import { editConcept, Learning, ConceptView, Knowledge, Revision, Exams, ExamView } from './study';
import { Planner, Labs } from './labs';
import { Glyph, Icon, IconButton, Overlay, Splitter } from './ui';
import { jobLabel, motionModes, motionSetting, panelDefaults, readEditors, readPanels, type Motion } from './workbench';
import './style.css';
import './styles/workbench.css';
const groups = [
  ['Workspace', ['Overview', 'Learning path', 'Notebook', 'Library']],
  ['Study', ['Knowledge map', 'Revision', 'Exams', 'Planner']],
  ['Laboratories', ['Code lab', 'Visualizations']]
] as const;
const icons: Record<string, Glyph> = {
  'Overview': 'overview', 'Learning path': 'learning', Notebook: 'note', Library: 'library',
  'Knowledge map': 'knowledge', Revision: 'revision', Exams: 'exam', Planner: 'planner',
  'Code lab': 'code', Visualizations: 'plot', note: 'note', resource: 'library', concept: 'learning', exam: 'exam'
};
const roles = ['Tutor', 'Research assistant', 'Programming tutor', 'Assessment generator', 'Study planner', 'Knowledge organizer'];
const templates = ['University subject', 'Concept study', 'Learning project', 'Programming project', 'Exam preparation', 'Independent research'];
const noDraftSubscription = () => () => {};
const emptyDraftSnapshot = () => 0;

// A deep link should follow the current editor when the student navigates away.
function syncEditorLink(wid: number, tab: Tab) {
  if (!location.hash.startsWith('#w/')) return;
  const hash = tab.id && ['note','concept','resource','file'].includes(tab.kind) ? '#w/' + wid + '/' + tab.kind + '/' + tab.id : '';
  history.replaceState(history.state, '', location.pathname + location.search + hash);
}

function App() {
  const [tick, refresh] = useState(0),
    [wid, setWid] = useState(stored('workspace', 0)),
    [dialog, form] = useState<Dialog | null>(null),
    [message, notice] = useState(''),
    [palette, setPalette] = useState(false),
    [menu, setMenu] = useState(''),
    [theme, setTheme] = useState(stored('theme', 'dark')),
    [panels, setPanels] = useState(() => readPanels(wid)),
    [narrow, setNarrow] = useState(() => matchMedia('(max-width: 1099px)').matches),
    [drawer, setDrawer] = useState(''),
    [focus, setFocus] = useState(false),
    [motion, setMotion] = useState<Motion>(() => motionSetting(stored('motion.v1', 'System'))),
    [shortcut, setShortcut] = useState(() => stored<string>('palette-key.v1', 'Ctrl K') === 'Alt K' ? 'Alt K' : 'Ctrl K'),
    [model, setModel] = useState(''),
    [homeOpen, setHomeOpen] = useState(() => !location.hash.startsWith('#w/')),
    [jump, setJump] = useState<{chunkId: number}>(),
    [ctx, select] = useState<Row>({}),
    [jid, setJob] = useState(0),
    [asking, askState] = useState({ prompt: '', role: 'Tutor', proposal: false, serial: 0 });
  const explorer = !focus && (narrow ? drawer === 'explorer' : panels.explorer);
  const storage = useData<StorageScope>('/storage');
  const version = storage.value?.version;
  const v4 = version === 4, atHome = v4 && homeOpen;
  const right = !atHome && !focus && !!wid && (narrow ? drawer === 'companion' : panels.companion);
  const panel = (visible: boolean) => {
    if (visible) setFocus(false);
    if (narrow) setDrawer(visible ? 'companion' : '');
    else setPanels(p => ({ ...p, companion: visible }));
  };
  const toggleExplorer = () => {
    setFocus(false);
    if (narrow) setDrawer(explorer ? '' : 'explorer');
    else setPanels(p => ({ ...p, explorer: !explorer }));
  };
  useEffect(() => {
    const query = matchMedia('(max-width: 1099px)');
    const update = () => { setNarrow(query.matches); setDrawer(''); };
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!narrow || !drawer || focus) return;
    const previous = document.activeElement;
    document.querySelector<HTMLElement>(drawer === 'explorer' ? '.side button' : '.comphead button')?.focus();
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, [drawer, narrow, focus]);
  const [layout, setLayout] = useState(() => readEditors(wid));
  const [fileViews, setFileViews] = useState<Record<number, FileView>>({});
  const [task, setTask] = useState<number | null>(null);
  const [resumeReady, setResumeReady] = useState<number | null>(null);
  const entering = useRef(0);
  const subjects = useData<Row[]>(v4 ? '/subjects' : '', tick);
  const drafts = useMemo(() => storage.value ? new NoteDraftStore(storage.value) : undefined, [storage.value]);
  useSyncExternalStore(drafts?.subscribe || noDraftSubscription, drafts?.snapshot || emptyDraftSnapshot);
  useEffect(() => {
    if (!drafts) return;
    drafts.importLegacy();
    const unload = (e: BeforeUnloadEvent) => {
      if (drafts.hasUnsaved()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', unload);
    return () => window.removeEventListener('beforeunload', unload);
  }, [drafts]);
  const isDirty = (t: Tab) => t.kind === 'note' && !!t.id && !!drafts?.isDirty('/workspaces/' + wid + '/notes/' + t.id);
  const list = useData<Row[]>('/workspaces', tick), spaces = list.value || [], base = '/workspaces/' + wid;
  const snapshot = useData(wid ? base : '', tick), data = snapshot.value;
  const [ai, setAI] = useState('Checking…');
  const active = layout.active;
  const reload = () => refresh(v => v + 1);
  useEffect(() => {
    if (!v4) return;
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [v4]);
  const pending = !!data?.jobs_pending;
  useEffect(() => {
    if (!pending)
      return;
    const t = setInterval(reload, 1500);
    return () => clearInterval(t);
  }, [pending, wid]);
  const change = (id: number, tab?: Tab, syncLink = true, resume?: SubjectResume | null, page?: number) => {
    setMenu('');
    setPanels(readPanels(id));
    setDrawer('');
    setJump(undefined);
    setWid(id);
    askState({ prompt: '', role: 'Tutor', proposal: false, serial: 0 });
    persist('workspace', id);
    select({});
    setJob(0);
    const next = resume ? { tabs: resume.tabs, active: resume.active } : readEditors(id);
    if (tab) {
      next.tabs = openTab(next.tabs, tab);
      next.active = tab;
    }
    if (syncLink) syncEditorLink(id, next.active);
    setLayout(next);
    if (v4) {
      const savedViews = resume?.files || {};
      if (page && tab?.id && savedViews[tab.id]?.page !== page) savedViews[tab.id] = { page };
      setFileViews(savedViews);
      setTask(resume?.task || null);
      setResumeReady(id);
      setHomeOpen(false);
    }
  };
  const enterSubject = async (id: number, tab?: Tab, page?: number) => {
    const sequence = ++entering.current;
    try {
      const resume = v4 ? await readSubjectResume(id) : undefined;
      if (entering.current === sequence) change(id, tab, !page, resume, page);
    } catch (error) {
      notice(String(error));
    }
  };
  const showHome = () => {
    entering.current++;
    setHomeOpen(true);
    setDrawer('');
    setMenu('');
    history.replaceState(history.state, '', location.pathname + location.search);
  };
  const open = (record: Tab, id?: number, chunkId?: number) => {
    const tab = {kind: record.kind, id: record.id, title: record.title};
    if (atHome || id && id !== wid) {
      if (id || wid) void enterSubject(id || wid, tab);
      return;
    }
    syncEditorLink(id || wid, tab);
    setJump(chunkId ? { chunkId } : undefined);
    if (tabKey(active) !== tabKey(tab)) select({});
    setDrawer('');
    setMenu('');
    setLayout(old => ({ tabs: openTab(old.tabs, tab), active: tab }));
  };
  useEffect(() => {
    if (version && !v4 && list.value && (!wid || !spaces.some(w => w.id === wid)))
      change(spaces.find(w => !w.archived)?.id || spaces[0]?.id || 0, undefined, false);
  }, [list.value, version]);
  useEffect(() => {
    if (version && !v4) persist('tabs' + wid, layout);
  }, [wid, layout, version]);
  useEffect(() => {
    if (v4 && !atHome && wid && resumeReady === wid) {
      saveSubjectResume(wid, { ...layout, files: fileViews, task }).catch(error => notice(String(error)));
    }
  }, [v4, atHome, wid, resumeReady, layout, fileViews, task]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    persist('theme', theme);
  }, [theme]);
  useEffect(() => {
    persist('layout.v1.' + wid, panels);
  }, [wid, panels]);
  useEffect(() => {
    document.documentElement.dataset.motion = motion.toLowerCase();
    persist('motion.v1', motion);
  }, [motion]);
  useEffect(() => {
    let live = true;
    const check = () => api('/status').then(r => { if (live) { setAI(r.status); setModel(r.model); } }).catch(() => live && setAI('Unavailable'));
    check();
    const t = setInterval(check, 30000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const paletteKey = shortcut === 'Alt K' ? e.altKey && !e.ctrlKey && !e.metaKey : (e.ctrlKey || e.metaKey) && !e.altKey;
      if (paletteKey && !e.shiftKey && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]:not([aria-label="Search workspace and commands"])')) {
        e.preventDefault();
        setPalette(v => !v);
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        setFocus(v => !v);
      }
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        setDrawer('');
        setPalette(false);
        setMenu('');
        form(null);
      }
    };
    window.addEventListener('keydown', key);
    const rejected = (e: PromiseRejectionEvent) => {
      notice(String(e.reason));
      e.preventDefault();
    };
    window.addEventListener('unhandledrejection', rejected);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('unhandledrejection', rejected);
    };
  }, [shortcut]);
  useEffect(() => {
    if (!version) return;
    let active = true;
    const follow = () => {
      const m = location.hash.match(/^#w\/(\d+)\/(note|concept|resource|file)\/(\d+)(?:\/p\/(\d+))?$/);
      if (!m)
        return;
      const [, id, kind, key, page] = m;
      if (kind === 'file' && !v4) return;
      const routes: Record<string, string> = { note: 'notes', concept: 'concepts', resource: 'resources', file: 'disk' };
      api('/workspaces/' + id + '/' + routes[kind] + '/' + key).then(r => {
        if (active && location.hash === m[0]) void enterSubject(+id, { kind, id: +key, title: r.title }, kind === 'file' && page ? +page : undefined);
      }).catch(e => { if (active) notice(String(e)); });
    };
    window.addEventListener('hashchange', follow);
    if (location.hash)
      follow();
    return () => { active = false; window.removeEventListener('hashchange', follow); };
  }, [version]);
  const error = (e: unknown) => notice(String(e));
  const createSpace = () => {
    setMenu('');
    form({
      title: v4 ? 'Create subject' : 'Create workspace',
      submit: v4 ? 'Create subject' : 'Create workspace',
      fields: [
        { name: 'name', label: v4 ? 'Subject name' : 'Workspace name', required: true },
        { name: 'template', label: 'Workspace type', options: templates },
        { name: 'structure', label: 'Starting structure', options: ['Blank', 'Include template notebook'] },
        { name: 'objective', label: 'Learning objective', type: 'textarea' },
        { name: 'level', label: 'Current level', options: ['Beginner', 'Intermediate', 'Advanced'] },
        { name: 'depth', label: 'Learning depth', options: ['Core', 'In depth', 'Survey'] },
        { name: 'minutes', label: 'Minutes per session', type: 'number', min: 1, max: 240, value: '25' }
      ],
      save: async (v) => {
        const { structure, ...rest } = v;
        const r = await api('/workspaces', 'POST', { ...rest, starter: structure !== 'Blank', minutes: Number(v.minutes) });
        await enterSubject(r.id, v4 ? { kind: 'Subject files', title: 'Subject files' } : undefined);
        reload();
      }
    });
  };
  const job = async (p: Row) => {
    if (ai !== 'Checking…' && ai !== 'Ready' && p.kind !== 'grade') {
      notice('New generation is unavailable. Start local Ollama with Qwen3:4b to generate study content.');
      return;
    }
    const r = await api(base + '/jobs', 'POST', p);
    setJob(r.id);
    panel(true);
    reload();
  };
  const ask = (prompt: string, role = 'Tutor', proposal = false) => {
    const selection = window.getSelection();
    const origin = selection?.anchorNode?.parentElement?.closest('.markdown, .excerpt');
    const selected = origin?.contains(selection?.focusNode || null) && selection?.toString().slice(0, 2400);
    if (selected)
      select(old => ({ ...old, selected }));
    askState({ prompt, role, proposal, serial: Date.now() });
    panel(true);
  };
  const w: Workspace = { drafts, wid, base, data: data || {}, version, tick, reload, open, form, error, job, select, ask,
    fileViews, task, setTask: v4 ? setTask : undefined,
    setFileView: v4 ? (id, view) => setFileViews(old => ({ ...old, [id]: view })) : undefined,
  };
  const manage = () => {
    if (!data)
      return;
    form({
      title: 'Workspace settings',
      submit: 'Save changes',
      fields: [
        { name: 'name', label: 'Workspace name', value: data.workspace.name, required: true },
        {
          name: 'status',
          label: 'Workspace status',
          options: ['Active', 'Archived'],
          value: data.workspace.archived ? 'Archived' : 'Active'
        }
      ],
      save: async (v) => {
        await api(base, 'PATCH', { name: v.name, archived: v.status === 'Archived' });
        reload();
      }
    });
  };
  const settings = async () => {
    const cfg = await api('/settings');
    form({
      title: 'Local inference settings',
      submit: 'Save settings',
      fields: [
        ...['temperature', 'num_ctx', 'num_predict', 'timeout'].map((k, i) => ({
          name: k,
          label: ['Temperature', 'Context tokens', 'Maximum output tokens', 'Timeout (seconds)'][i],
          value: String(cfg[k]),
          required: true
        })),
        { name: 'think', label: 'Thinking mode', options: ['Off', 'On'], value: cfg.think ? 'On' : 'Off' }
      ],
      save: async (v) => {
        await api('/settings', 'PUT', {
          temperature: +v.temperature,
          num_ctx: +v.num_ctx,
          num_predict: +v.num_predict,
          timeout: +v.timeout,
          think: v.think === 'On'
        });
      }
    });
  };
  return <Ctx.Provider value={w}>
    <div
      className={['app', explorer ? 'with-explorer' : '', right ? 'with-ai' : '', focus ? 'focused' : ''].join(' ')}
      style={{ '--explorer': panels.explorerWidth + 'px', '--panel': panels.companionWidth + 'px' } as React.CSSProperties}>
      <header className="top">
        <div className="brand"><Icon name="studio" /><span>StudyFlow <b>Studio{version && version >= 3 ? ' V' + version : ''}</b></span></div>
        <span className="divider" />
        <span className="workspace-name" dir="auto">{data?.workspace.name}</span>
        <button className="searchbar" aria-label="Search workspace and commands" onClick={() => setPalette(true)}><Icon name="search"/><span>Search workspace</span><kbd>{shortcut}</kbd></button>
        <div className="toptools">
          <button className="focus-toggle" title={focus ? 'Exit focus mode (Ctrl+Shift+F)' : 'Focus mode (Ctrl+Shift+F)'} aria-label={focus ? 'Exit focus mode (Ctrl+Shift+F)' : 'Focus mode (Ctrl+Shift+F)'} aria-pressed={focus} onClick={() => setFocus(!focus)}><Icon name="expand"/>{focus && <span>Exit focus</span>}</button>
          <IconButton name="view" label="View preferences" onClick={() => setMenu('view')} />
          <IconButton name="bell" label="Notification center" onClick={() => setMenu('jobs')} />
          <button className="comp-toggle" title="Toggle companion" aria-label="Toggle companion" disabled={!wid} aria-expanded={right} onClick={() => panel(!right)}><Icon name="companion"/><span>Companion</span></button>
        </div>
      </header>
      <nav className="rail" aria-label="Activity rail">
        <IconButton name="explorer" label="Toggle explorer" aria-expanded={explorer} onClick={toggleExplorer}/>
        <IconButton name="search" label="Search" onClick={() => setPalette(true)}/>
        {['Knowledge map','Visualizations','Planner'].map(name => <IconButton key={name} name={icons[name]} label={name} disabled={!wid} aria-current={active.kind === name ? 'page' : undefined} onClick={() => open({kind:name,title:name})}/>)}
        <IconButton name="settings" label="AI settings" onClick={() => void settings()}/>
      </nav>
      {narrow && (explorer || right) && <button className="drawer-back" aria-label="Close panel" onClick={() => setDrawer('')}/>}
      <aside className="side" aria-label="Workspace explorer" hidden={!explorer}>
        <div className="sidecontent">
        <header className="panel-title"><h2>Explorer</h2><IconButton name="view" label="Hide explorer" onClick={toggleExplorer}/></header>
        {v4 && <button onClick={showHome}>University subjects</button>}
        <div className="switch">
          <button title="Switch workspace" onClick={() => setMenu(menu === 'spaces' ? '' : 'spaces')}>
            <b className="avatar">{data?.workspace.name.slice(0, 1) || 'S'}</b>
            <span>{data?.workspace.name || 'Workspaces'}</span>
            <Icon name="arrow" />
          </button>
        </div>
        <button className="create" onClick={() => wid && !atHome ? setMenu(menu === 'create' ? '' : 'create') : createSpace()}>＋ <span>Create</span></button>
        {v4 && !atHome && <div className="navgroup"><button title="Subject files" onClick={() => open({ kind: 'Subject files', title: 'Subject files' })}><Icon name="explorer" />Subject files</button></div>}
        {groups.map(([label, links]) => <div className="navgroup" key={label}>
          <small>{label}</small>
          {links.map(name => <button
            key={name}
            disabled={!wid}
            title={name}
            aria-current={active.kind === name ? 'page' : undefined}
            className={active.kind === name ? 'current' : ''}
            onClick={() => open({ kind: name, title: name })}>
            <Icon name={icons[name]}/>
            <span>{name}</span>
          </button>)}
        </div>)}
        {data && <>
          <ExplorerFiles kind="note" title="Code files" records={data.notes.filter((n: Row) => fileIdentity(n).icon === 'code')} active={active} />
          <ExplorerFiles kind="note" title="Notes" records={data.notes.filter((n: Row) => fileIdentity(n).icon === 'note')} active={active} />
          <ExplorerFiles kind="resource" title="Resources" records={data.resources} active={active} />
        </>}
        </div>
        <Splitter label="Explorer width" value={panels.explorerWidth} min={180} max={360} direction={1} resize={v => setPanels(p => ({...p, explorerWidth:v}))}/>
      </aside>
      <main inert={narrow && !!drawer && !focus}>
        {!atHome && <EditorTabs tabs={layout.tabs} active={active} open={open} dirty={isDirty} close={t => {
          const index = layout.tabs.findIndex(x => tabKey(x) === tabKey(t));
          const tabs = layout.tabs.filter(x => tabKey(x) !== tabKey(t));
          const next = tabKey(active) === tabKey(t) ? tabs[Math.min(index, tabs.length - 1)] : active;
          if (next !== active) { select({}); setJump(undefined); }
          syncEditorLink(wid, next);
          setLayout({tabs, active: next});
          requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.editor-tab[aria-current]')?.focus());
        }}/>}
        <div className="canvas" tabIndex={-1} key={wid + tabKey(active)}>
          {drafts?.importError && <p className="warning" role="status">{drafts.importError} <button onClick={() => drafts.importLegacy()}>Retry draft import</button></p>}
          {atHome ? (subjects.value ? <SubjectHome subjects={subjects.value} enter={id => void enterSubject(id)} create={createSpace} />
            : <Empty>{subjects.error || 'Loading subjects…'} {subjects.error && <button onClick={reload}>Retry</button>}</Empty>) :
            list.error || snapshot.error || storage.error ? <Empty>{list.error || snapshot.error || storage.error} <button onClick={storage.error ? () => location.reload() : reload}>Retry</button></Empty> : !list.value || !drafts ? <Empty>Opening workspace…</Empty> : !wid ? <>
            <Title eyebrow="Workspace explorer" title="Open your first workspace" />
            <Empty>Create a workspace to organize your first subject or project.<p><button className="primary" onClick={createSpace}>＋ Create workspace</button></p></Empty>
          </> : !data ? <p>Opening workspace…</p> : <View tab={active} manage={manage} jump={jump} />}
        </div>
      </main>
      {!!wid && <aside className="companion" aria-label="Qwen companion" hidden={!right}>
        <Splitter label="Companion width" value={panels.companionWidth} min={280} max={480} direction={-1} resize={v => setPanels(p => ({...p, companionWidth:v}))}/>
        <Companion key={wid} ctx={ctx} jid={jid} setJob={setJob} asking={asking} status={ai} visible={right} model={model} close={() => panel(false)} />
      </aside>}
      <footer className="status">
        <span><i className={ai === 'Ready' ? 'online' : ''} />Ollama · {ai}</span>
        <span className="status-detail">{model && <code>{model}</code>}<span>SQLite · Local workspace</span></span>
      </footer>
    </div>
    {menu && <Overlay key={menu} title={{spaces:'Workspaces',create:'Create',jobs:'Generation activity',view:'View preferences'}[menu] || 'Menu'}
      position={['jobs','view'].includes(menu) ? 'top-right' : 'top-left'} close={() => setMenu('')}>
      <div className="menu">
        {menu === 'view' ? <>
          <h3>View preferences</h3>
          <label>Theme<select value={theme} onChange={e => setTheme(e.target.value)}><option value="dark">Obsidian</option><option value="light">Light</option></select></label>
          <label>Search shortcut<select value={shortcut} onChange={e => { setShortcut(e.target.value); persist('palette-key.v1', e.target.value); }}><option>Ctrl K</option><option>Alt K</option></select></label>
          <label>Motion<select value={motion} onChange={e => setMotion(motionSetting(e.target.value))}>{motionModes.map(m => <option key={m}>{m}</option>)}</select></label>
          <button onClick={() => { setPanels(panelDefaults); setDrawer(''); setFocus(false); setMenu(''); }}>Reset workspace layout</button>
        </> : menu === 'spaces' ? <>
          <h3>{v4 ? 'Subjects' : 'Workspaces'}</h3>
          {spaces.map(s => <button key={s.id} onClick={() => void enterSubject(s.id)}>{s.name}{s.archived ? ' · archived' : ''}</button>)}
          <button onClick={createSpace}>{v4 ? '＋ New subject' : '＋ New workspace'}</button>
        </> : menu === 'create' ? <>
          {[
            [v4 ? 'Subject' : 'Workspace', createSpace],
            [v4 ? 'Chapter' : 'Module', () => newModule(w)],
            ['Note', () => makeNote(w)],
            ['Resource', () => open({ kind: 'Library', title: 'Library' })],
            ['Code file', () => makeNote(w, {}, true)],
            ['Task', () => newTask(w)]
          ].map(([name, fn]) => <button key={String(name)} onClick={() => {
            setMenu('');
            (fn as () => void)();
          }}>＋ {String(name)}</button>)}
        </> : <>
          <h3>Generation activity</h3>
          {(data?.jobs || []).map((j: Row) => <button key={j.id} onClick={() => {
            setJob(j.id);
            panel(true);
            setMenu('');
          }}>
            {j.kind}
            <small>{j.state}</small>
          </button>)}
          {!data?.jobs.length && <p>No generation activity yet.</p>}
        </>}
      </div>
    </Overlay>}
    {palette && <Palette close={() => setPalette(false)} create={createSpace} />}
    {dialog && <FormDialog dialog={dialog} close={() => form(null)} />}
    {message && <div className="toast" role="alert">{message}<button aria-label="Dismiss notification" onClick={() => notice('')}>×</button></div>}
  </Ctx.Provider>;
}

function ExplorerFiles({kind, title, records, active}: {kind: 'note' | 'resource'; title: string; records: Row[]; active: Tab}) {
  const w = useW();
  const [expanded, expand] = useState(false);
  if (!records.length) return null;
  return <details className="file-tree" onToggle={e => expand(e.currentTarget.open)}>
    <summary>{title} <small>{records.length}</small></summary>
    {expanded && records.map(r => <button key={r.id} aria-current={active.kind === kind && active.id === r.id ? 'page' : undefined}
      title={r.title} onClick={() => w.open({kind, id:r.id, title:r.title})}>
      <Icon name={fileIdentity(r, kind).icon}/><span dir="auto">{r.title}</span>
    </button>)}
  </details>;
}

function EditorTabs({ tabs, active, open, close, dirty }: {
  tabs: Tab[]; active: Tab; open: (t: Tab) => void; close: (t: Tab) => void; dirty: (t: Tab) => boolean;
}) {
  const w = useW(), strip = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({left: false, right: false});
  const measure = () => {
    const el = strip.current!;
    const left = el.scrollLeft > 1, right = el.scrollWidth - el.clientWidth - el.scrollLeft > 1;
    setEdges(old => old.left === left && old.right === right ? old : {left, right});
  };
  useLayoutEffect(() => {
    const el = strip.current!;
    const reveal = () => {
      el.querySelector('.chosen')?.scrollIntoView({block:'nearest', inline:'nearest'});
      measure();
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(el);
    return () => observer.disconnect();
  }, [active, tabs]);
  const overflow = edges.left || edges.right;
  const scroll = (direction: number) => strip.current!.scrollBy({left: direction * strip.current!.clientWidth * .75});
  return <nav className="editor-strip" aria-label="Open editors">
    {overflow && <IconButton className="tab-prev" name="arrow" label="Scroll tabs left" disabled={!edges.left} onClick={() => scroll(-1)}/>}
    <div className="tabbar" ref={strip} onScroll={measure} onKeyDown={e => {
      const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.editor-tab')];
      const i = buttons.indexOf(e.target as HTMLButtonElement);
      if (i < 0) return;
      let next = i;
      switch (e.key) {
        case 'Home': next = 0; break;
        case 'End': next = tabs.length - 1; break;
        case 'ArrowLeft': next = (i + tabs.length - 1) % tabs.length; break;
        case 'ArrowRight': next = (i + 1) % tabs.length; break;
        default: return;
      }
      e.preventDefault(); buttons[next].focus(); open(tabs[next]);
    }}>
      {tabs.map(t => {
        const record = t.kind === 'note' ? w.data.notes?.find((n: Row) => n.id === t.id) : null;
        const title = record?.title || t.title;
        const chosen = tabKey(t) === tabKey(active);
        return <div key={tabKey(t)} data-file={!!t.id} className={chosen ? 'chosen' : undefined}>
          <button className="editor-tab" title={title} aria-current={chosen ? 'page' : undefined} onClick={() => open(t)}>
            <Icon name={record ? fileIdentity(record).icon : icons[t.kind] || 'note'}/><span dir="auto">{title}</span>
            {dirty(t) && <span className="dirty" aria-label="Unsaved changes">●</span>}
          </button>
          {t.kind !== 'Overview' && <IconButton name="close" label={'Close ' + title} onClick={() => close(t)}/>}
        </div>;
      })}
    </div>
    {overflow && <IconButton name="arrow" label="Scroll tabs right" disabled={!edges.right} onClick={() => scroll(1)}/>}
  </nav>;
}

function Palette({ close, create }: { close: () => void; create: () => void }) {
  const w = useW(), [q, set] = useState(''), [cursor, move] = useState('');
  const query = q.trim().toLowerCase();
  const { value, error } = useData<Row[]>(query ? '/search?q=' + encodeURIComponent(query) : '');
  const navigate = (tab: Tab, wid?: number) => {
    w.open(tab, wid);
    close();
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.canvas')?.focus());
  };
  const results = [
    ...(value || []).map(r => {
      const file = fileIdentity(r, r.kind);
      return {key: r.wid + '/' + r.kind + '/' + r.id, title: r.title as string,
        icon: r.kind === 'concept' ? icons.concept : file.icon, detail: r.workspace + ' / ' + (r.kind === 'concept' ? 'Concept' : file.label),
        run: () => navigate(r as Tab, r.wid)};
    }),
    ...groups.flatMap(g => [...g[1]]).filter(x => w.wid && x.toLowerCase().includes(query)).map(x => ({
      key: x, title: x, icon: icons[x], detail: '', run: () => navigate({kind:x, title:x})
    })),
    ...('create workspace'.includes(query) ? [{key: 'create', title: 'Create workspace', icon: 'plus' as const, detail: '', run: () => { close(); create(); }}] : [])
  ];
  const index = Math.max(0, results.findIndex(r => r.key === cursor));
  const selected = results[index];
  useLayoutEffect(() => {
    document.getElementById('palette-option-' + index)?.scrollIntoView({block: 'nearest'});
  }, [selected?.key, index]);
  return <Overlay title="Search workspace and commands" close={close}>
    <div className="modal">
      <header><input aria-label="Search workspace and commands" role="combobox" aria-autocomplete="list" aria-controls="palette-results"
        aria-expanded="true" aria-activedescendant={selected ? 'palette-option-' + index : undefined} autoFocus maxLength={200}
        placeholder="Search notes, concepts, resources or commands…" value={q}
        onChange={e => { set(e.target.value); move(''); }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') { e.preventDefault(); selected?.run(); }
          if (selected && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            move(results[(index + results.length + (e.key === 'ArrowDown' ? 1 : -1)) % results.length].key);
          }
        }}/><button onClick={close}>Esc</button></header>
      <div className="results" id="palette-results" role="listbox" aria-label="Search results">
        {results.map((r, i) => <Item key={r.key} id={'palette-option-' + i} role="option" tabIndex={-1} aria-selected={i === index}
          icon={r.icon} title={r.title} detail={r.detail} click={r.run}/>)}
      </div>
      {!results.length && <p role="status">{error || (query && !value ? 'Searching…' : 'No matching files or commands.')}</p>}
    </div>
  </Overlay>;
}

function View({ tab, manage, jump }: {
  jump?: {chunkId: number};
  tab: Tab;
  manage: () => void;
}) {
  const w = useW();
  switch (tab.kind) {
    case 'Notebook':
    case 'Code lab': return <Notebook code={tab.kind === 'Code lab'} />;
    case 'note': return <NoteEditor id={tab.id!} />;
    case 'file': return <DiskViewer id={tab.id!} />;
    case 'Subject files': return <SubjectFiles />;
    case 'Library': return <Library />;
    case 'resource': return <Reader id={tab.id!} jump={jump} />;
    case 'Learning path': return <Learning />;
    case 'concept': return <ConceptView id={tab.id!} />;
    case 'Knowledge map': return <Knowledge />;
    case 'Revision': return <Revision />;
    case 'Planner': return <Planner />;
    case 'Exams': return <Exams />;
    case 'exam': return <ExamView id={tab.id!} />;
    case 'Visualizations': return <Labs />;
  }
  const d = w.data,
    recent = d.concepts.filter((c: Row) => c.studied).sort((a: Row, b: Row) => b.studied.localeCompare(a.studied))[0],
    first = d.concepts[0], module = d.modules[0];
  const concept = recent || first;
  const task = w.task ? d.tasks.find((item: Row) => item.id === w.task) : undefined;
  const start = () => concept ? w.open({kind:'concept', id:concept.id, title:concept.title})
    : module ? editConcept(w, module.id) : newModule(w);
  return <>
    <Title eyebrow={d.workspace.template} title={d.workspace.name}>
      {w.version === 4 && <button onClick={() => w.open({ kind: 'Subject files', title: 'Subject files' })}>Subject files</button>}
      <button onClick={manage}>Settings</button></Title>
    {task && <Item title={task.title} detail="Resume task" icon="planner"
      click={() => w.open({ kind: 'Planner', title: 'Planner' })} />}
    {d.workspace.objective && d.workspace.objective.trim() !== d.workspace.name.trim() && <p className="lead">{d.workspace.objective}</p>}
    <section className="study-next">
      <div className="next-icon"><Icon name={recent ? 'revision' : 'learning'}/></div>
      <div><h2>{concept?.title || module?.title || 'Build your learning path'}</h2>
        <p>{recent ? 'Last studied · ' + recent.stage : first ? 'First concept in your learning path.' : module ? 'Add a concept to begin studying this ' + (w.version === 4 ? 'chapter.' : 'module.') : 'Group the concepts you want to study into a ' + (w.version === 4 ? 'chapter.' : 'module.')}</p>
        <div className="actions"><button className="primary" onClick={start}>{recent ? 'Resume' : first ? 'Study concept' : module ? 'Add your first concept' : 'Add your first ' + (w.version === 4 ? 'chapter' : 'module')} <Icon name="arrow"/></button>
          {!module && <button onClick={() => w.job({kind:'outline'})}>Generate a path</button>}
        </div>
      </div>
    </section>
    {module && <section>
      <div className="sectionhead"><h2>Learning path</h2><button onClick={() => w.open({kind:'Learning path', title:'Learning path'})}>Open path →</button></div>
      {d.modules.slice(0, 5).map((m: Row) => <Item key={m.id} icon="learning" title={m.title}
        detail={d.concepts.filter((c: Row) => c.module_id === m.id).length + ' concepts'}
        click={() => w.open({kind:'Learning path', title:'Learning path'})}/>)}
    </section>}
    <Section name="Workspace files">
      {[...d.notes.map((r: Row) => ({...r, kind:'note'})), ...d.resources.map((r: Row) => ({...r, resource_type:r.kind, kind:'resource'}))].slice(0,6).map(r => {
        const file = fileIdentity(r, r.kind);
        return <Item key={r.kind + r.id} icon={file.icon} title={r.title} detail={[file.label, r.folder].filter(Boolean).join(' / ')} click={() => w.open(r as Tab)}/>;
      })}
      {!d.notes.length && !d.resources.length && <button onClick={() => makeNote(w)}>＋ Write a note</button>}
    </Section>
    {recent && <div className="metrics" aria-label="Study progress">
      {[[d.modules.length, 'Modules'], [d.concepts.length, 'Concepts'],
        [d.concepts.filter((c: Row) => c.status === 'Mastered').length, 'Mastered'],
        [d.tasks.filter((t: Row) => !t.done).length, 'Open tasks']].map(([n,label]) =>
        <div key={label}><strong>{n}</strong><span>{label}</span></div>)}
    </div>}
  </>;
}

function JobAge({ created }: { created: string }) {
  const start = Date.parse(created.replace(' ', 'T') + 'Z');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (!Number.isFinite(start)) return null;
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  return <small>Submitted {Math.floor(seconds / 60)}m {seconds % 60}s ago</small>;
}

function Companion({ ctx, jid, setJob, asking, status, visible, model, close }: {
  ctx: Row;
  jid: number;
  setJob: (n: number) => void;
  asking: Row;
  status: string;
  visible: boolean;
  model: string;
  close: () => void;
}) {
  const w = useW(),
    [prompt, set] = useState(''),
    [role, choose] = useState('Tutor'),
    [proposal, draft] = useState(false),
    [item, show] = useState<Row | null>(null),
    [cancelId, setCancelId] = useState(0),
    [sending, busy] = useState(false),
    [fault, fail] = useState('');
  useEffect(() => {
    if (asking.serial) {
      set(asking.prompt);
      choose(asking.role);
      draft(asking.proposal);
    }
  }, [asking]);
  useEffect(() => {
    show(null);
    fail('');
    if (!jid)
      return;
    const es = new EventSource('/api' + w.base + '/jobs/' + jid + '/stream');
    es.onmessage = e => {
      const j = JSON.parse(e.data);
      show(j);
      fail('');
      if (!['queued', 'running'].includes(j.state)) {
        es.close();
        w.reload();
      }
    };
    es.onerror = () => fail('Connection interrupted. Reconnecting…');
    return () => es.close();
  }, [jid, w.base]);
  const submit = async () => {
    busy(true);
    try {
      const { page: _page, ...authorized } = ctx;
      await w.job({ kind: proposal ? 'proposal' : 'companion', role, prompt, ...authorized });
      set('');
    }
    finally {
      busy(false);
    }
  };
  const body = useRef<HTMLDivElement>(null), content = useRef<HTMLDivElement>(null), following = useRef(true);
  useLayoutEffect(() => {
    following.current = true;
  }, [jid]);
  useLayoutEffect(() => {
    if (!visible || !item || !body.current || !content.current) return;
    const scroll = body.current;
    const follow = () => { if (following.current) scroll.scrollTop = scroll.scrollHeight; };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(content.current);
    return () => observer.disconnect();
  }, [visible, item?.id, item?.partial, item?.state]);
  const params = item ? JSON.parse(item.params) : {};
  const verified = params.answer_format === 'markdown';
  const saved = item?.result ? JSON.parse(item.result) : null;
  const result = item?.kind === 'companion' && saved !== null ? companionAnswer(saved, verified) : saved;
  const partial = item?.kind === 'companion' ? companionAnswer(item.partial, verified) : item?.partial;
  const original = item?.kind === 'companion' && !verified && typeof saved === 'string' && !!saved && saved === result;
  const incomplete = item && ['cancelled','failed'].includes(item.state);
  const running = item && ['queued','running'].includes(item.state);
  const cancel = async () => {
    setCancelId(jid);
    try { await api(w.base + '/jobs/' + jid + '/cancel', 'POST'); }
    catch (e) { setCancelId(0); w.error(e); }
  };
  const names = { resource_id: w.data.resources, note_id: w.data.notes, concept_id: w.data.concepts };
  const { selected, ...scope } = ctx;
  const state = item && (item.id === cancelId && ['queued','running'].includes(item.state) ? 'Cancellation requested' : jobLabel(item.state));
  return <>
    <header className="comphead"><Icon name="companion"/><h2>Qwen companion</h2><IconButton name="close" label="Hide companion" onClick={close}/></header>
    <div className="compbody" ref={body} onScroll={e => {
      const el = e.currentTarget;
      following.current = el.scrollHeight - el.clientHeight - el.scrollTop < 8;
    }}><div ref={content}>
      <div className="model-line"><code>{model || 'Ollama'}</code><small>{status}</small></div>
      <label>AI role<select value={role} onChange={e => choose(e.target.value)}>{roles.map(r => <option key={r}>{r}</option>)}</select></label>
      <h3 className="micro-heading">Context</h3>
      <div className="context">
        <span className="chip"><Icon name="layers"/>{w.data.workspace?.name || 'Workspace'}</span>
        {Object.entries(names).map(([key, rows]) => ctx[key] && <span className="chip" key={key + ctx[key]}><Icon name={key === 'note_id' ? fileIdentity(rows?.find((r: Row) => r.id === ctx[key]) || {}).icon : key === 'resource_id' ? 'library' : 'learning'}/>{rows?.find((r: Row) => r.id === ctx[key])?.title || key.replace('_id', '')}<button aria-label={'Remove ' + key.replace('_id','') + ' context'} onClick={() => w.select({})}>×</button></span>)}
        {ctx.chunk_id && <span className="chip" key={ctx.chunk_id}>{ctx.page ? 'Page ' + ctx.page : 'Excerpt #' + ctx.chunk_id}</span>}
        {selected && <details className="selection"><summary>Selection · {selected.length} characters</summary><p dir="auto">{selected}</p><button onClick={() => w.select(scope)}>Remove selection</button></details>}
      </div>
      {!!w.data.jobs?.length && <label>History<select value={jid || ''} onChange={e => setJob(+e.target.value)}>
        <option value="">Choose a generation</option>
        {w.data.jobs.map((j: Row) => <option key={j.id} value={j.id}>#{j.id}　{j.kind} · {j.state}</option>)}
      </select></label>}
      {item && <div className="answer">
        <h3>{item.kind === 'companion' ? 'Response' : item.kind} <small className={"job-state " + item.state} role="status">{state}</small></h3>
        {visible && ['queued','running'].includes(item.state) && <JobAge created={item.created_at}/>}
        {item.error && <p className="err">{item.error}</p>}
        {item.kind === 'companion' && <p className="job-question" dir="auto">{params.prompt}</p>}
        {incomplete && partial && <small>Partial response</small>}
        {partial && result === null && <pre>{partial}</pre>}
        {item.kind === 'companion' && !result && !running && !partial && <p>No final answer was saved.</p>}
        {original && <details key={item.id}><summary>Original saved response</summary>
          <small>This generation stored its output as a single message.</small><Markdown text={result}/>
          <button onClick={() => makeNote(w, {body: result})}>Save to notes</button>
        </details>}
        {item.kind === 'grade' && result?.remaining != null
          ? <p>{result.graded} graded this run. {result.remaining} remaining. {params.exam_id && <button onClick={() => w.open({ kind: 'exam', id: params.exam_id, title: 'Exam attempt' })}>Open exam</button>}</p>
          : !original && result !== null && (typeof result === 'string' ? <Markdown text={result} /> : <pre>{JSON.stringify(result, null, 2)}</pre>)}
        {!original && typeof result === 'string' && !!result.trim() && item.state === 'done' && <button onClick={() => makeNote(w, { body: result })}>Save to notes</button>}
        {JSON.parse(item.sources).length > 0 && <details>
          <summary>Sources used</summary>
          {JSON.parse(item.sources).map((s: Row) => {
            const isNote = (s.source.startsWith('Note · ') || s.source === 'Selected text') && params.note_id;
            const isResource = params.resource_id && (s.source === 'Selected text' || s.source.startsWith('Resource · ') || (params.chunk_id && / · page \d+$/.test(s.source)));
            const record = isNote ? w.data.notes?.find((n: Row) => n.id === params.note_id) : isResource ? w.data.resources?.find((r: Row) => r.id === params.resource_id) : null;
            return <div className="source" key={s.source}>
              {record ? <button onClick={() => w.open({kind: isNote ? 'note' : 'resource', id: record.id, title: record.title}, w.wid, isResource ? params.chunk_id : undefined)}>{s.source} ↗</button> : <b>{s.source}</b>}
              <p dir="auto">{s.text}</p>
            </div>;
          })}
        </details>}

      </div>}
      {status === 'Offline' && <p className="offline-help">Start Ollama locally to send a question. Saved generations are available in History.</p>}
      {fault && <p className="err">{fault}</p>}
      {(w.data.proposals || []).map((p: Row) => <div className="proposal" key={p.id}>
        <h3>Review {p.tool.replaceAll('_', ' ')}</h3>
        <pre>{JSON.stringify(JSON.parse(p.args), null, 2)}</pre>
        {[true, false].map(yes => <button
          key={String(yes)}
          onClick={async () => {
            await api(w.base + '/proposals/' + p.id + '?approve=' + yes, 'POST');
            w.reload();
          }}>
          {yes ? 'Approve' : 'Decline'}
        </button>)}
      </div>)}
    </div></div>
    <form className="composer" onSubmit={e => {
      e.preventDefault();
      if (!running && !sending && prompt.trim() && status === 'Ready') void submit();
    }}>
      <textarea
        aria-label="Ask companion"
        placeholder="Ask about this workspace…"
        value={prompt}
        maxLength={2000}
        onChange={e => set(e.target.value)} />
      <label className="inline"><input type="checkbox" checked={proposal} onChange={e => draft(e.target.checked)} />Use workspace tools</label>
      <div>
        <small>{status === 'Ready' ? 'Local inference ready' : 'Ollama · ' + status}</small>
        {running ? <button type="button" className="primary" disabled={cancelId === jid} onClick={cancel}>Cancel generation</button> :
          <button disabled={!prompt.trim() || sending || status !== 'Ready'} className="primary">Send ↑</button>}
      </div>
    </form>
  </>;
}
createRoot(document.getElementById('root')!).render(<App />);
