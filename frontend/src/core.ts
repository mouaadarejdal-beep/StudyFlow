// SQLite row shapes vary by endpoint. The API publishes the request contracts at /openapi.json.

export type Row = Record<string, any>;

export type Tab = {
  kind: string;
  id?: number;
  title: string;
};
export const home: Tab = { kind: 'Overview', title: 'Overview' };

export function openTab(tabs: Tab[], tab: Tab) { return tabs.some(t => t.kind === tab.kind && t.id === tab.id) ? tabs : [...tabs, tab]; }

export function tabKey(t: Tab) { return t.kind + ':' + (t.id ?? ''); }

export function dateKey(d = new Date()) { return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); }

export function minutesFocused(sessions: Row[], days: number, now = new Date()) {
  const since = new Date(now);
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - days + 1);
  return Math.floor(sessions.reduce((sum, r) => sum + Math.max(0, Math.min(r.ended ?? (r.started + r.seconds), now.getTime() / 1000) - Math.max(r.started, since.getTime() / 1000)), 0) / 60);
}

export function stats(values: number[]) {
  if (!values.length)
    return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sorted = [...values].sort((a, b) => a - b), mid = Math.floor(values.length / 2);
  return {
    count: values.length,
    min: sorted[0],
    max: sorted.at(-1)!,
    mean,
    median: values.length % 2 ? sorted[mid] : (sorted[mid] + sorted[mid - 1]) / 2,
    sd: Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length)
  };
}

export function regression(points: number[][]) {
  const x = stats(points.map(p => p[0])), y = stats(points.map(p => p[1]));
  if (!x || !y || !x.sd)
    return null;
  const slope = points.reduce((s, p) => s + (p[0] - x.mean) * (p[1] - y.mean), 0) / (points.length * x.sd ** 2);
  return { slope, intercept: y.mean - slope * x.mean };
}

export function sortFrames(values: number[]) {
  const a = [...values], frames = [[...a]];
  for (let i = 0; i < a.length; i++)
    for (let j = 1; j < a.length - i; j++)
      if (a[j - 1] > a[j]) {
        [a[j - 1], a[j]] = [a[j], a[j - 1]];
        frames.push([...a]);
      }
  return frames;
}

export function searchFrames(values: number[], target: number) {
  let lo = 0, hi = values.length - 1;
  const steps: number[] = [];
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    steps.push(mid);
    if (values[mid] === target)
      break;
    if (values[mid] < target)
      lo = mid + 1;
    else
      hi = mid - 1;
  }
  return steps;
}

export function stored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem('studyflow:' + key) || 'null') ?? fallback;
  }
  catch {
    return fallback;
  }
}

export function persist(key: string, value: unknown) { localStorage.setItem('studyflow:' + key, JSON.stringify(value)); }
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export async function api<T = Row>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const r = await fetch('/api' + path, {
    method,
    headers: { 'X-StudyFlow': 'local', ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({ detail: r.statusText }));
    throw new HttpError(r.status, typeof e.detail === 'string' ? e.detail : JSON.stringify(e.detail));
  }
  return r.json();
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// The persisted note ID is the editor route for both prose and source files.
export function fileIdentity(record: Row, kind = 'note') {
  if (kind === 'resource') return { icon: 'library', label: record.resource_type || 'Resource' } as const;
  const languages: Record<string, string> = { python: 'Python', c: 'C', cpp: 'C++' };
  if (record.language) return { icon: 'code', label: (languages[record.language] || record.language) + ' file' } as const;
  return { icon: 'note', label: 'Note' } as const;
}

export function tickLabel(value: number, spacing: number) {
  if (Math.abs(value) <= Math.abs(spacing) * Number.EPSILON * 8) return '0';
  return Number(value.toPrecision(4)).toString();
}

// Older Qwen templates sometimes stored the thinking delimiter in the content.
// Only interpret standalone delimiters before the answer or its first code fence.
export function companionAnswer(result: unknown, verified = false): string {
  if (typeof result !== 'string') {
    if (!result || typeof result !== 'object') return '';
    const saved = result as Row;
    const answer = saved.answer ?? saved.message?.content ?? saved.content;
    return typeof answer === 'string' ? answer : '';
  }
  if (verified) return result;
  if (result.trimStart().startsWith('<think>')) {
    const end = result.indexOf('</think>');
    return end < 0 ? '' : result.slice(end + 8).trimStart();
  }
  const marker = /^\s*<\/think>[ \t]*\r?$/m.exec(result);
  if (marker && !/^\s*(```|~~~)/m.test(result.slice(0, marker.index))) {
    return result.slice(marker.index + marker[0].length).trimStart();
  }
  return result;
}
