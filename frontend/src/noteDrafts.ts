import { api, HttpError } from './core.ts';

export type StorageScope = { scope: string; previousScope?: string | null; importV2: boolean; version: number };
type NoteFields = {
  title: string; body: string; folder: string; tags: string; language: string;
  concept_id: number | null; resource_id: number | null; anchor: string;
};
export type NoteRecord = NoteFields & {
  id: number; wid: number; version: number; updated_at: string;
  file_id?: number; file_path?: string; file_missing?: boolean;
};
type DraftRecord = { key: string; raw: string; note: NoteRecord };
type DraftView = {
  note: NoteRecord;
  status: string;
  dirty: boolean;
  conflict: NoteRecord | null;
  error: string;
};

function fields(note: NoteRecord): NoteFields {
  const { title, body, folder, tags, language, concept_id, resource_id, anchor } = note;
  return { title, body, folder, tags, language, concept_id, resource_id, anchor };
}

function readDraft(key: string, storage: Storage): DraftRecord | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const note = JSON.parse(raw) as NoteRecord | null;
    if (!note || !Number.isSafeInteger(note.id) || !Number.isSafeInteger(note.wid) ||
        !Number.isSafeInteger(note.version) || note.version < 1 ||
        typeof note.body !== 'string' || typeof note.title !== 'string' ||
        typeof note.updated_at !== 'string') return null;
    return { key, raw, note };
  } catch {
    return null;
  }
}

export class NoteDraftStore {
  private readonly prefix: string;
  private readonly sessions = new Map<string, NoteDraft>();
  private readonly listeners = new Set<() => void>();
  private revision = 0;
  importError = '';

  constructor(private readonly config: StorageScope, private readonly storage = localStorage) {
    this.prefix = config.version >= 3 ? 'studyflow:v' + config.version + ':' + config.scope + ':' : 'studyflow:';
  }

  private keys() {
    return Array.from({ length: this.storage.length }, (_, i) => this.storage.key(i) || '');
  }

  private change = () => {
    this.revision++;
    this.listeners.forEach(listener => listener());
  };

  private onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(this.prefix + 'draft/')) this.change();
  };

  subscribe = (listener: () => void) => {
    if (!this.listeners.size) window.addEventListener('storage', this.onStorage);
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) window.removeEventListener('storage', this.onStorage);
    };
  };

  snapshot = () => this.revision;

  importLegacy() {
    if (!this.config.importV2 && !this.config.previousScope) return;
    const marker = this.prefix + 'draft-imported';
    try {
      if (this.storage.getItem(marker)) return;
      for (const key of this.keys()) {
        const previous = 'studyflow:v3:' + this.config.previousScope + ':';
        const v3 = !!this.config.previousScope && key.startsWith(previous);
        const v2 = this.config.importV2 && key.startsWith('studyflow:draft') && !this.storage.getItem(previous + 'draft-imported');
        if (!v3 && !v2) continue;
        const match = key.slice(v3 ? previous.length : 'studyflow:'.length)
          .match(/^draft(\/workspaces\/(\d+)\/notes\/(\d+))(?:\/([\w-]+))?$/);
        const item = match && readDraft(key, this.storage);
        if (!match || !item || item.note.wid !== +match[2] || item.note.id !== +match[3]) continue;
        if (this.storage.getItem(key + '.resolved') === item.raw) continue;
        const next = this.prefix + 'draft' + match[1] + (v3 ? '/v3-' : '/v2-') + (match[4] || 'legacy');
        if (!this.storage.getItem(next)) this.storage.setItem(next, item.raw);
      }
      this.storage.setItem(marker, '1');
      this.importError = '';
    } catch {
      this.importError = 'Browser storage could not copy every draft. Free up browser storage and retry the import.';
    }
    this.change();
  }

  list(path: string) {
    const key = this.prefix + 'draft' + path;
    try {
      return this.keys().filter(candidate => (candidate === key || candidate.startsWith(key + '/')) && !candidate.endsWith('.resolved'))
        .map(candidate => readDraft(candidate, this.storage))
        .filter((record): record is DraftRecord => record !== null &&
          this.storage.getItem(record.key + '.resolved') !== record.raw)
        .sort((a, b) => b.note.updated_at.localeCompare(a.note.updated_at));
    } catch {
      return [];
    }
  }

  isDirty(path: string) {
    return !!this.sessions.get(path)?.snapshot().dirty || this.list(path).length > 0;
  }

  hasUnsaved() {
    return [...this.sessions.values()].some(session => session.snapshot().dirty);
  }

  open(path: string, note: NoteRecord, onSave: () => void) {
    const existing = this.sessions.get(path);
    if (existing) return existing;
    const key = this.prefix + 'draft' + path + '/' + crypto.randomUUID();
    const session = new NoteDraft(this, path, key, note, onSave, () => this.sessions.delete(path));
    this.sessions.set(path, session);
    return session;
  }

  put(key: string, note: NoteRecord) {
    const existed = !!this.storage.getItem(key);
    this.storage.setItem(key, JSON.stringify(note));
    if (!existed) this.change();
  }

  resolve(key: string, source?: DraftRecord) {
    try {
      this.storage.removeItem(key);
      this.storage.removeItem(key + '.resolved');
      // Another browser tab may still be writing to the source key.
      if (source && this.storage.getItem(source.key) === source.raw) {
        this.storage.setItem(source.key + '.resolved', source.raw);
      }
    } finally {
      this.change();
    }
  }
}

export class NoteDraft {
  private view: DraftView;
  private listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private saving = false;
  private source?: DraftRecord;
  private saved: NoteRecord;

  constructor(private readonly store: NoteDraftStore, private readonly path: string, readonly key: string,
    saved: NoteRecord, private readonly onSave: () => void, private readonly release: () => void) {
    this.saved = saved;
    this.view = { note: saved, status: 'Saved', dirty: false, conflict: null, error: '' };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      clearTimeout(this.timer);
      if (!this.listeners.size) {
        if (this.view.dirty && this.view.status === 'Editing') void this.flush();
        this.maybeRelease();
      }
    };
  };

  snapshot = () => this.view;

  private change(patch: Partial<DraftView>) {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach(listener => listener());
  }

  private maybeRelease() {
    if (!this.view.dirty && !this.saving && !this.listeners.size) this.release();
  }

  private persist() {
    try {
      this.store.put(this.key, this.view.note);
    } catch {
      this.change({ error: 'Browser storage is full or unavailable. Keep this page open or download the draft until it saves.' });
    }
  }

  private clearDraft() {
    try {
      this.store.resolve(this.key, this.source);
      return '';
    } catch {
      return 'Studio could not clear the browser recovery copy.';
    } finally {
      this.source = undefined;
    }
  }

  update(patch: Partial<NoteFields>) {
    this.change({
      note: { ...this.view.note, ...patch, updated_at: new Date().toISOString() },
      dirty: true,
      status: this.view.conflict ? 'Revision conflict' : 'Editing',
      error: '',
    });
    this.persist();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 550);
  }

  review(draft: DraftRecord, saved: NoteRecord) {
    if (this.view.dirty) return;
    this.setSaved(saved);
    this.source = draft;
    const conflict = draft.note.version === this.saved.version ? null : this.saved;
    this.change({ note: draft.note, conflict, dirty: true, error: '', status: conflict ? 'Revision conflict' : 'Recovered local draft' });
    this.persist();
  }

  setSaved(saved: NoteRecord) {
    if (saved.version <= this.saved.version) return;
    this.saved = saved;
    if (!this.view.dirty) this.change({ note: saved });
    else if (!this.saving && this.view.conflict) this.change({ conflict: saved });
  }

  async flush(replace = false) {
    clearTimeout(this.timer);
    if (this.saving || !this.view.dirty || (this.view.conflict && !replace)) return;
    this.saving = true;
    this.change({ status: 'Saving…', error: '' });
    try {
      if (replace && this.view.conflict) {
        this.change({ note: { ...this.view.note, version: this.view.conflict.version }, conflict: null });
        this.persist();
      }
      while (this.view.dirty) {
        const note = this.view.note;
        const { version } = await api<{ version: number }>(this.path, 'PUT', { ...fields(note), version: note.version });
        this.saved = { ...note, version };
        if (note === this.view.note) {
          const error = this.clearDraft();
          this.change({ note: this.saved, dirty: false, status: 'Saved', error });
          this.onSave();
        } else {
          this.change({ note: { ...this.view.note, version } });
          this.persist();
        }
      }
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) {
        try {
          this.saved = await api<NoteRecord>(this.path);
          this.change({ conflict: this.saved, status: 'Revision conflict', error: 'A newer revision is saved. Your draft is available below.' });
        } catch {
          this.change({ status: 'Save failed', error: 'Studio could not load the saved revision. Your draft is still available.' });
        }
      } else {
        this.change({ status: 'Save failed', error: String(error) });
      }
    } finally {
      this.saving = false;
      this.maybeRelease();
    }
  }

  async keepBoth() {
    if (this.saving || !this.view.conflict) return;
    this.saving = true;
    this.change({ status: 'Saving copy…', error: '' });
    try {
      const { note } = this.view;
      const suffix = ' (recovered draft)';
      const copy = await api<{ id: number }>(this.path.slice(0, this.path.lastIndexOf('/')), 'POST', {
        ...fields(note), title: Array.from(note.title).slice(0, 240 - suffix.length).join('') + suffix,
      });
      if (this.view.note === note) this.useSaved();
      this.onSave();
      return copy.id;
    } catch (error) {
      this.change({ status: 'Revision conflict', error: String(error) });
    } finally {
      this.saving = false;
      this.maybeRelease();
    }
  }

  useSaved() {
    clearTimeout(this.timer);
    const error = this.clearDraft();
    this.change({ dirty: false, note: this.saved, conflict: null, status: 'Saved', error });
  }
}
