import { useEffect, useRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { clampWidth } from './workbench';

const paths = {
  studio: 'M3 18 10 4h7l-7 14Zm10 2 7-14 2 4-5 10Z',
  explorer: 'M3 5h7l2 3h9v12H3Z', search: 'M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  overview: 'M3 4h18v16H3z M3 9h18 M9 9v11',
  learning: 'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1z M12 6v14',
  note: 'M5 3h11l3 3v15H5z M8 10h8 M8 14h6',
  library: 'M4 4v16 M8 4v16 M12 5v15 M15 5l5 14',
  knowledge: 'M5 5h4v4H5z M2 16h4v4H2z M16 14h4v4h-4z M7 9l-3 7 M9 8l8 6',
  revision: 'M3 9a9 9 0 1 1 1 9 M3 3v6h6 M12 7v5l4 2',
  exam: 'M5 4h14v17H5z M8 10l2 2 5-5 M8 16h8',
  planner: 'M3 6h18v15H3z M3 10h18 M7 3v5 M17 3v5 M7 14h3 M13 14h3',
  code: 'm8 6-6 6 6 6 m8-12 6 6-6 6 M14 4l-4 16',
  plot: 'M3 3v17h18 M5 15l5-7 4 5 6-9',
  settings: 'M3 6h8m4 0h6 M3 17h3m4 0h11 M11 3v6h4V3z M6 14v6h4v-6z',
  companion: 'M4 4h16v13H9l-5 4z M8 9h8 M8 12h5',
  view: 'M3 4h18v16H3z M8 4v16 M17 4v16', expand: 'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',
  bell: 'M5 16c2-2 2-4 2-7a5 5 0 0 1 10 0c0 3 0 5 2 7z M10 20h4',
  plus: 'M12 4v16 M4 12h16', close: 'm6 6 12 12 M18 6 6 18',
  arrow: 'm9 5 7 7-7 7', layers: 'm3 8 9-5 9 5-9 5z M3 13l9 5 9-5 M3 17l9 5 9-5',
} as const;
export type Glyph = keyof typeof paths;
export function Icon({ name }: { name: Glyph }) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
export function IconButton({ name, label, ...props }: { name: Glyph; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} title={label} aria-label={label}><Icon name={name} /></button>;
}
export function Splitter({ label, value, min, max, direction, resize }: {
  label: string; value: number; min: number; max: number; direction: 1 | -1; resize: (v: number) => void;
}) {
  const start = useRef({ x: 0, width: 0 });
  return <div className="resize" role="separator" aria-label={label} aria-orientation="vertical" aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} tabIndex={0} title={label + ' · drag or use arrow keys'}
    onPointerDown={e => { start.current = { x: e.clientX, width: value }; e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(clampWidth(start.current.width + direction * (e.clientX - start.current.x), min, max)); }}
    onKeyDown={e => { if (['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) {
      e.preventDefault();
      resize(e.key === 'Home' ? min : e.key === 'End' ? max : clampWidth(value + (e.key === 'ArrowLeft' ? -16 : 16) * direction, min, max));
    } }} />;
}
// Native modal supplies focus containment, Escape and inert background content.
export function Overlay({ title, close, children, position }: { title: string; close: () => void; children: ReactNode; position?: 'top-right' | 'top-left' }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement;
    dialog.showModal();
    return () => { dialog.close(); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={ref} className={'overlay ' + (position || '')} aria-label={title}
    onClick={e => {
      if (e.target !== e.currentTarget) return;
      const b = e.currentTarget.getBoundingClientRect();
      if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close();
    }} onCancel={e => { e.preventDefault(); close(); }}>{children}</dialog>;
}
