import { api, type Tab } from './core';

export type Region = { x0: number; y0: number; x1: number; y1: number };
export type FileView = { page: number; region?: Region | null };
export type SubjectResume = {
  tabs: Tab[];
  active: Tab;
  files: Record<number, FileView>;
  task: number | null;
};
export type DiskFile = {
  id: number; title: string; path: string; kind: string; missing?: boolean;
  note_id?: number | null; resource_id?: number | null;
};

export async function uploadLocal<T>(path: string, file: Blob): Promise<T> {
  const response = await fetch('/api' + path, { method: 'POST', headers: { 'X-StudyFlow': 'local' }, body: file });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: response.statusText }));
    throw new Error(error.detail);
  }
  return response.json();
}

const writes = new Map<number, Promise<unknown>>();
export function saveSubjectResume(wid: number, resume: SubjectResume) {
  const next = (writes.get(wid) || Promise.resolve()).catch(() => {})
    .then(() => api('/workspaces/' + wid + '/resume', 'PUT', resume));
  writes.set(wid, next);
  const forget = () => { if (writes.get(wid) === next) writes.delete(wid); };
  void next.then(forget, forget);
  return next;
}

export async function readSubjectResume(wid: number) {
  await writes.get(wid)?.catch(() => {});
  return api<SubjectResume | null>('/workspaces/' + wid + '/resume');
}
