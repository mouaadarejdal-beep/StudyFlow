import { useEffect, useState, useId } from 'react';
import { api, dateKey, minutesFocused, persist, stored, tickLabel, regression, Row, searchFrames, sortFrames, stats } from './core';
import { Empty, Item, newTask, Section, Title, useData, useW } from './shared';

export function Planner() {
  const w = useW(),
    { value: p } = useData(w.base + '/plan', w.tick),
    [now, tick] = useState(Date.now()),
    [offset, week] = useState(0),
    [length, setLength] = useState(25);
  useEffect(() => {
    const t = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const focus = w.data.focus,
    active = focus.find((r: Row) => !r.ended),
    left = active ? Math.max(0, Math.ceil(active.started + active.seconds - now / 1000)) : 0;
  useEffect(() => {
    if (active && left === 0)
      w.reload();
  }, [active?.id, left === 0]);
  const monday = new Date();
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7 + offset * 7);
  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(d.getDate() + i);
    return d;
  });
  const goals = () => w.form({
    title: 'Study goals',
    submit: 'Save goals',
    fields: [
      {
        name: 'daily',
        label: 'Daily focus minutes',
        type: 'number',
        min: 1,
        max: 1440,
        value: String(p?.goals.daily || 25)
      },
      {
        name: 'weekly',
        label: 'Weekly focus minutes',
        type: 'number',
        min: 1,
        max: 10080,
        value: String(p?.goals.weekly || 125)
      }
    ],
    save: async (v) => {
      await api(w.base + '/goals?daily=' + v.daily + '&weekly=' + v.weekly, 'PUT');
      w.reload();
    }
  });
  return <>
    <Title title="Study planner" eyebrow={w.data.workspace.name}>
      <button onClick={goals}>Goals</button>
      <button className="primary" onClick={() => newTask(w)}>＋ Task</button>
    </Title>
    <div className="sectionhead">
      <h2>{monday.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
      <div>
        <button onClick={() => week(offset - 1)}>‹</button>
        <button onClick={() => week(0)}>This week</button>
        <button onClick={() => week(offset + 1)}>›</button>
      </div>
    </div>
    <div className="week">
      {dates.map(d => <div key={dateKey(d)} className={dateKey(d) === dateKey() ? 'today' : ''}>
        <small>{d.toLocaleDateString(undefined, { weekday: 'short' })}</small>
        <strong>{d.getDate()}</strong>
        {w.data.tasks.filter((t: Row) => t.due === dateKey(d)).map((t: Row) => <button key={t.id} onClick={() => newTask(w, t)}>{t.title}</button>)}
      </div>)}
    </div>
    <Section name="Next session">
      {p?.task && <Item
        title={p.task.title}
        detail={'Next deadline · ' + (p.task.due || 'Unscheduled') + ' · ' + p.task.priority}
        icon="planner"
        click={() => newTask(w, p.task)} />}
      {p?.concept && <Item
        title={p.concept.title}
        detail={p.concept.reason + ' · ' + p.concept.planned_minutes + ' min'}
        icon="learning"
        click={() => w.open({ kind: 'concept', title: p.concept.title, id: p.concept.id })} />}
      <button
        onClick={() => w.ask('Propose a study schedule using pending deadlines, reviews and my available time.', 'Study planner', true)}>Draft a schedule</button>
    </Section>
    <Section name="Tasks">
      {w.data.tasks.map((t: Row) => <div className="task" key={t.id}>
        <input
          aria-label={'Complete ' + t.title}
          type="checkbox"
          checked={!!t.done}
          onChange={async () => {
            await api(w.base + '/tasks/' + t.id, 'PUT', { title: t.title, due: t.due || null, priority: t.priority, done: !t.done });
            w.reload();
          }} />
        <button className={t.done ? 'strike' : ''} onClick={() => newTask(w, t)}>{t.title}</button>
        <small>{t.due || 'No deadline'} · {t.priority}</small>
        {w.setTask && <button aria-pressed={w.task === t.id} aria-label={'Resume task ' + t.title}
          onClick={() => w.setTask?.(w.task === t.id ? null : t.id)}>{w.task === t.id ? 'Resume task' : 'Set for resume'}</button>}
      </div>)}
    </Section>
    <Section name="Focus timer">
      <div className="timer">
        <strong>{active ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : length + ':00'}</strong>
        {active ? <button onClick={async () => {
          await api(w.base + '/focus/stop', 'POST');
          w.reload();
        }}>End session</button> : <>
          <input
            aria-label="Focus minutes"
            type="number"
            min={1}
            max={240}
            value={length}
            onChange={e => setLength(+e.target.value)} />
          <button onClick={async () => {
            await api(w.base + '/focus?minutes=' + length, 'POST');
            w.reload();
          }}>Start focus</button>
        </>}
      </div>
      <p>{minutesFocused(focus, 1)} / {p?.goals.daily} min today　·　{minutesFocused(focus, 7)} / {p?.goals.weekly} min in the last seven days</p>
      <details>
        <summary>Focus history</summary>
        {focus.map((f: Row) => <p key={f.id}>{new Date(f.started * 1000).toLocaleString()} · {f.ended ? Math.round((f.ended - f.started) / 60) + ' min' : 'In progress'}</p>)}
      </details>
    </Section>
  </>;
}

function Plot({ points, kind = 'line', fit = false, xLabel, yLabel, tableOpen, showTable }: {
  tableOpen: boolean; showTable: (open: boolean) => void;
  points: number[][]; kind?: 'line' | 'scatter' | 'bars'; fit?: boolean; xLabel: string; yLabel: string;
}) {
  const clip = useId();
  const xs = stats(points.map(p => p[0])), ys = stats(points.map(p => p[1]));
  if (!xs || !ys) return <Empty>No finite numeric values in this selection.</Empty>;
  const line = fit ? regression(points) : null;
  const fitted = line ? [xs.min, xs.max].map(x => line.slope * x + line.intercept) : [];
  const minY = Math.min(0, ys.min, ...fitted), maxY = Math.max(0, ys.max, ...fitted);
  const px = (x: number) => xs.min === xs.max ? 325 : 67 + 516 * (x - xs.min) / (xs.max - xs.min);
  const py = (y: number) => 210 - 180 * (y - minY) / (maxY - minY || 1);
  const series = kind === 'scatter' ? 'Observations' : kind === 'bars' ? 'Bin counts' : yLabel;
  return <figure className="plot-figure">
    <figcaption><span className="plot-legend" data-series={kind}>{series}</span>
      {line && <span className="plot-legend" data-series="fit">Least-squares fit</span>}
      <span className="chart-count">{points.length} {kind === 'bars' ? 'bins' : 'points'}</span>
    </figcaption>
    <svg className="plot" viewBox="0 0 620 260" role="img" aria-label={yLabel + ' by ' + xLabel + '. ' + points.length + ' plotted values.'}>
      <defs><clipPath id={clip}><rect x={50} y={25} width={550} height={190}/></clipPath></defs>
      <text x={10} y={16}>{yLabel}</text>
      {[0,1,2,3,4].map(i => <g key={i}>
        <line x1={60} x2={592} y1={30 + 45*i} y2={30 + 45*i} stroke="var(--border-subtle)"/>
        <text textAnchor="end" x={55} y={34 + 45*i}>{tickLabel(maxY - (maxY - minY)*i/4, (maxY - minY)/4)}</text>
      </g>)}
      <g clipPath={'url(#' + clip + ')'}>
        {kind === 'line' ? <polyline fill="none" stroke="var(--accent)" strokeWidth={2.5} points={points.map(([x,y]) => [px(x),py(y)].join(',')).join(' ')}/>
          : kind === 'bars' ? points.map(([x,y],i) => <rect key={i} x={px(x)-6} y={Math.min(py(y),py(0))} width={12} height={Math.abs(py(y)-py(0))} fill="var(--accent)"/>)
          : points.map(([x,y],i) => <circle key={i} cx={px(x)} cy={py(y)} r={3.5} fill="var(--secondary)"/>)}
        {line && <line x1={px(xs.min)} x2={px(xs.max)} y1={py(fitted[0])} y2={py(fitted[1])} stroke="var(--accent)" strokeDasharray="7 4" strokeWidth={2}/>}
      </g>
      {(xs.min === xs.max ? [xs.min] : [xs.min, xs.min / 2 + xs.max / 2, xs.max]).map((x,i) => <text textAnchor="middle" key={i} x={px(x)} y={230}>{tickLabel(x, (xs.max - xs.min)/2)}</text>)}
      <text textAnchor="middle" x={325} y={250}>{xLabel}</text>
    </svg>
    <details open={tableOpen}><summary onClick={e => { e.preventDefault(); showTable(!tableOpen); }}>View plotted values</summary>
      {tableOpen && <div className="scroll"><table><thead><tr><th>{xLabel}</th><th>{yLabel}</th></tr></thead><tbody>{points.map(([x,y],i) => <tr key={i}><td>{x}</td><td>{y}</td></tr>)}</tbody></table></div>}
    </details>
  </figure>;
}

function Parameter({ label, value, set, min, max, step }: {
  label: string; value: number; set: (n: number) => void; min: number; max: number; step: number;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return <div className="parameter"><label>{label}
    <input type="range" min={min} max={max} step={step} value={value} onChange={e => set(+e.target.value)}/>
  </label><input type="number" aria-label={label + ' exact value'} min={min} max={max} step={step} value={draft}
    onChange={e => { setDraft(e.target.value); if (e.target.value !== '' && e.target.validity.valid) set(e.target.valueAsNumber); }}
    onBlur={() => setDraft(String(value))}/></div>;
}
const modes = ['Functions', 'Normal distribution', 'Sorting', 'Binary search', 'Trees', 'Linear regression', 'CSV exploration'];

export function Labs() {
  const w = useW();
  const key = 'experiment.v1.' + w.wid;
  const [state, setState] = useState(() => {
    const saved = stored<Row>(key, {});
    const index = (n: number) => Number.isSafeInteger(n) && n >= 0 ? n : 0;
    return {
      mode: modes.includes(saved.mode) ? String(saved.mode) : modes[0],
      param: saved.param >= .2 && saved.param <= 4 ? Number(saved.param) : 1,
      fn: ['line', 'square'].includes(saved.fn) ? String(saved.fn) : 'sin',
      input: typeof saved.input === 'string' ? saved.input : '9, 2, 7, 1, 4, 8',
      step: index(saved.step), wanted: Number.isFinite(saved.wanted) ? Number(saved.wanted) : 4,
      depth: [1,2,3,4,5].includes(saved.depth) ? Number(saved.depth) : 3,
      rid: index(saved.rid), x: index(saved.x), y: index(saved.y ?? 1),
      chart: saved.chart === 'Histogram' ? 'Histogram' : 'Scatter', tableOpen: saved.tableOpen === true
    };
  });
  const { mode, param, fn, input, step, wanted, depth, rid, x, y, chart, tableOpen } = state;
  const update = (patch: Partial<typeof state>) => setState(old => ({ ...old, ...patch }));
  useEffect(() => { persist(key, state); }, [key, state]);
  const tableView = { tableOpen, showTable: (open: boolean) => update({tableOpen: open}) };
  const data = useData(rid ? w.base + '/resources/' + rid : ''),
    table: string[][] = data.value?.table || [],
    samples = input.split(',').map(x => x.trim()).filter(Boolean).slice(0, 48).map(Number).filter(Number.isFinite);
  const entries = input.split(',');
  const invalidRegression = mode === 'Linear regression' && (entries.length < 2 || entries.length > 48 ||
    entries.some(n => !n.trim() || !Number.isFinite(Number(n))));
  const sorted = [...samples].sort((a, b) => a - b),
    frames = sortFrames(samples),
    search = searchFrames(sorted, wanted),
    steps = mode === 'Sorting' ? frames.length : search.length,
    at = Math.min(step, Math.max(0, steps - 1));
  const dataset = table.slice(1).filter(r => r[x]?.trim() && r[y]?.trim()).map(r => [Number(r[x]), Number(r[y])]).filter(p => p.every(Number.isFinite));
  const series = Array.from({ length: 121 }, (_, i) => {
    const t = (i - 60) / 10;
    return [
      t,
      mode === 'Normal distribution' ? Math.exp(-.5 * (t / param) ** 2) / (param * Math.sqrt(2 * Math.PI)) : fn === 'sin' ? Math.sin(t * param) : fn === 'square' ? param * t * t : param * t
    ];
  });
  const observations = chart === "Scatter" ? dataset.map(p => p[1]) : table.slice(1).filter(row => row[y]?.trim()).map(row => Number(row[y])).filter(Number.isFinite);
  const ys = stats(observations),
    hist = Array.from({ length: 12 }, (_, i) => [ys ? ys.min + (ys.max - ys.min) * i / 12 : i, 0]);
  if (ys)
    for (const value of observations)
      hist[Math.min(11, Math.floor((value - ys.min) / (ys.max - ys.min || 1) * 12))][1]++;
  const experiment = ({
    mode,
    parameter: param,
    fn,
    samples,
    searchTarget: wanted,
    step: at,
    depth,
    csvColumns: [table[0]?.[x], table[0]?.[y]],
    statistics: ys
  });
  return <>
    <Title title="Visualization laboratory" eyebrow="Interactive demonstrations" />
    <label>Demonstration<select value={mode} onChange={e => {
      update({mode: e.target.value, step: 0, tableOpen: false});
    }}>
      {modes.map(m => <option key={m}>{m}</option>)}
    </select></label>
    {['Functions', 'Normal distribution'].includes(mode) && <>
      <div className="toolbar">
        {mode === 'Functions' && <select aria-label="Function" value={fn} onChange={e => update({fn: e.target.value})}>
          <option value="sin">sin(ax)</option>
          <option value="square">ax²</option>
          <option value="line">ax</option>
        </select>}
        <Parameter label={mode === 'Functions' ? 'Coefficient' : 'Standard deviation'} value={param} min={.2} max={4} step={.1} set={param => update({param})}/>
      </div>
      <Plot {...tableView} points={series} xLabel="x" yLabel={mode === 'Functions' ? 'f(x)' : 'Probability density'} />
    </>}
    {['Sorting', 'Binary search', 'Linear regression'].includes(mode) && <label>Numeric samples (comma separated)<input aria-invalid={invalidRegression} aria-describedby={invalidRegression ? 'sample-help' : undefined} value={input} onChange={e => {
      update({input: e.target.value, step: 0});
    }} />{invalidRegression && <small id="sample-help" className="err">Enter 2–48 numbers separated by commas. Example: 1, 3, 5</small>}</label>}
    {mode === 'Linear regression' && !invalidRegression && <>
      <Plot {...tableView} kind="scatter" xLabel="Sample index" yLabel="Sample value" fit points={samples.map((y, i) => [i, y])} />
      <p>Sample index on x · sample value on y · least-squares fit</p>
    </>}
    {['Sorting', 'Binary search'].includes(mode) && <>
      {mode === 'Binary search' && <label>Search target<input type="number" value={wanted} onChange={e => {
        update({wanted: +e.target.value, step: 0});
      }} /></label>}
      <div className="cells">
        {(mode === 'Sorting' ? frames[at] : sorted).map((n, i) => <b className={mode === 'Binary search' && search[at] === i ? 'picked' : ''} key={i}>{n}</b>)}
      </div>
      <div className="toolbar">
        <button disabled={at === 0} onClick={() => update({step: at - 1})}>← Back</button>
        <small>{mode === 'Sorting' ? 'Bubble sort · swap' : 'Binary search · probe'} {at + 1} / {steps}</small>
        <button disabled={at >= steps - 1} onClick={() => update({step: at + 1})}>Step →</button>
      </div>
      {mode === 'Binary search' && at === steps - 1 && <p>{sorted[search[at]] === wanted ? 'Target found' : 'Target absent'}</p>}
    </>}
    {mode === 'Trees' && <>
      <Parameter label="Tree depth" value={depth} min={1} max={5} step={1} set={depth => update({depth})}/>
      <svg viewBox="0 0 620 275" className="plot" role="img" aria-label={'Binary tree with ' + depth + ' levels and ' + (2 ** depth - 1) + ' nodes'}>
        {Array.from({ length: 2 ** depth - 1 }, (_, i) => {
          const p = (i: number) => {
            const l = Math.floor(Math.log2(i + 1));
            return [(i - 2 ** l + 1.5) * 620 / 2 ** l, 28 + 53 * l];
          };
          const [x, y] = p(i), [px, py] = p(Math.floor((i - 1) / 2));
          return <g key={i}>
            {i > 0 && <line x1={px} y1={py} x2={x} y2={y} stroke="var(--secondary)" />}
            <circle cx={x} cy={y} r={13} fill="var(--surface-panel)" stroke="var(--accent)" />
            <text textAnchor="middle" x={x} y={y + 4}>{i + 1}</text>
          </g>;
        })}
      </svg>
    </>}
    {mode === 'CSV exploration' && <>
      <select aria-label="CSV dataset" value={rid} onChange={e => update({rid: +e.target.value, x: 0, y: 1})}>
        <option value={0}>Select imported CSV</option>
        {w.data.resources.filter((r: Row) => r.kind === 'csv').map((r: Row) => <option key={r.id} value={r.id}>{r.title}</option>)}
      </select>
      {table.length > 0 && <>
        <div className="fields">
          {[['X', x, (x: number) => update({x})], ['Y', y, (y: number) => update({y})]].map(([s, val, fn]) => <label key={String(s)}>{String(s)} column<select value={Number(val)} onChange={e => (fn as (n: number) => void)(+e.target.value)}>
            {table[0].map((h, i) => <option key={i} value={i}>{h}</option>)}
          </select></label>)}
        </div>
        <select aria-label="Chart type" value={chart} onChange={e => update({chart: e.target.value})}><option>Scatter</option><option>Histogram</option></select>
        <Plot {...tableView} xLabel={chart === 'Scatter' ? table[0][x] : table[0][y] + ' · bin start'} yLabel={chart === 'Scatter' ? table[0][y] : 'Count'} points={chart === 'Scatter' ? dataset : ys ? hist : []} kind={chart === 'Scatter' ? 'scatter' : 'bars'} />
        {ys && <p>{ys.count} observations · mean {ys.mean.toFixed(3)} · median {ys.median.toFixed(3)} · SD {ys.sd.toFixed(3)}</p>}
        <small>First 1,000 data rows · population standard deviation</small>
      </>}
    </>}
    <div className="toolbar">
      <button className="primary" disabled={invalidRegression || (mode === 'CSV exploration' && !ys) || (['Sorting','Binary search'].includes(mode) && !samples.length)} onClick={() => w.ask('Explain this demonstration and its results: ' + JSON.stringify(experiment))}>Explain demonstration</button>
      <button onClick={() => w.ask('Recommend one of these demonstrations for my objective: ' + modes.join(', '))}>Recommend a demonstration</button>
    </div>
  </>;
}
