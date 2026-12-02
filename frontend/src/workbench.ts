import { home, stored, tabKey, type Tab } from './core.ts';

export type Panels = { explorer: boolean; companion: boolean; explorerWidth: number; companionWidth: number };
export const clampWidth = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const panelDefaults: Panels = { explorer: true, companion: true, explorerWidth: 248, companionWidth: 336 };
export function normalizePanels(input: Partial<Panels> | null): Panels {
  const width = (n: unknown, defaultValue: number, min: number, max: number) =>
    typeof n === 'number' && Number.isFinite(n) ? clampWidth(n, min, max) : defaultValue;
  return {
    explorer: typeof input?.explorer === 'boolean' ? input.explorer : true,
    companion: typeof input?.companion === 'boolean' ? input.companion : true,
    explorerWidth: width(input?.explorerWidth, 248, 180, 360),
    companionWidth: width(input?.companionWidth, 336, 280, 480)
  };
}
export function readPanels(wid: number) {
  return normalizePanels(stored('layout.v1.' + wid, {
    ...panelDefaults, explorer: !stored('slim', false), companion: stored('companion', true),
    companionWidth: stored('panelWidth', 336)
  }));
}
export const motionModes = ['System', 'Balanced', 'Reduced'] as const;
export type Motion = typeof motionModes[number];
export const motionSetting = (value: unknown): Motion => motionModes.find(m => m === value) || 'System';
export function jobLabel(state: string) {
  return ({ queued: 'Queued', running: 'Running', done: 'Completed', failed: 'Failed', cancelled: 'Cancelled', partial: 'Partially completed' } as Record<string, string>)[state] || state;
}

export function readEditors(wid: number) {
  const saved = stored<{tabs?: Tab[]; active?: Tab} | null>('tabs' + wid, null);
  const tabs: Tab[] = [home];
  const valid = (t: Tab) => t && typeof t.title === 'string' && typeof t.kind === 'string' &&
    (t.id === undefined || (Number.isSafeInteger(t.id) && t.id > 0));
  if (Array.isArray(saved?.tabs)) {
    for (const t of saved.tabs) {
      if (valid(t) && !tabs.some(other => tabKey(t) === tabKey(other))) {
        tabs.push({kind: t.kind, title: t.title, id: t.id});
      }
    }
  }
  const active = saved?.active && valid(saved.active) ? tabs.find(t => tabKey(t) === tabKey(saved.active!)) : home;
  return {tabs, active: active || home};
}
