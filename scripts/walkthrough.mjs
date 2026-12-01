import assert from 'node:assert/strict';
import { withBrowser } from './browser.mjs';
const origin = process.argv[2];
const captureDir = process.env.STUDYFLOW_STYLE_CAPTURE;
await withBrowser(origin, async ({send,evaluate,click,viewport,capture,until}) => {
  await viewport(1366,768);
  await send('Page.enable');
  await send('Page.navigate', { url: origin });
  await until(() => evaluate("document.querySelector('h1')?.textContent==='Browser verification'"), 'Workspace failed to open');
  if (captureDir) await capture('workbench-1366');
  await click('Notebook', "document.querySelector('.side')");
  await click('＋ New note');
  await until(() => evaluate("document.querySelector('.modal input[name=title]')!==null"), 'Note form missing');
  await evaluate("document.querySelector('.modal input[name=title]').value='Browser persistence';document.querySelector('.modal').requestSubmit()");
  await until(() => evaluate("document.querySelector('textarea.editor')!==null"), 'Editor failed to open');
  await evaluate(`(()=>{const e=document.querySelector('textarea.editor');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'A saved browser note');e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await until(async () => {
    const r = await fetch(origin + '/api/search?q=A%20saved%20browser%20note');
    return (await r.json()).length === 1;
  }, 'Autosave did not reach SQLite');
  await send('Page.reload');
  await until(() => evaluate("document.querySelector('textarea.editor')?.value==='A saved browser note'"), 'Note did not reopen after reload');
  for (const [nav, title] of [
    ['Learning path', 'Learning path'],
    ['Library', 'Resource library'],
    ['Planner', 'Study planner'],
    ['Visualizations', 'Visualization laboratory'],
    ['Revision', 'Revision center'],
    ['Exams', 'Exam simulator']
  ]) {
    await click(nav, "document.querySelector('.side')");
    await until(() => evaluate('document.querySelector("h1")?.textContent===' + JSON.stringify(title)), 'Could not open ' + nav);
  }
  await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true}))");
  assert(await until(() => evaluate("!!document.querySelector('.results')"), 'Command palette missing'));
  if (captureDir) {
    await click('Esc');
    await click('Visualizations', "document.querySelector('.side')");
    await until(() => evaluate("!!document.querySelector('.plot-figure svg')"), 'Plotted series missing');
    await capture('visualization');
    const fit = () => evaluate("document.documentElement.scrollWidth <= innerWidth && document.querySelector('main').getBoundingClientRect().width >= Math.min(360,innerWidth - 48)");
    for (const [width,height] of [[1920,1080],[1366,768],[1280,720],[683,384],[320,640]]) {
      await viewport(width,height);
      await until(fit, 'Workbench overflows at ' + width);
    }
    await click('Toggle explorer');
    await until(() => evaluate("!document.querySelector('.side').hidden && document.querySelector('main').inert"), 'Explorer drawer missing');
    await click('Hide explorer');
    await viewport(1366,768);
    await evaluate("document.querySelector('[aria-label=\"Companion width\"]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))");
    await until(() => evaluate("document.querySelector('[aria-label=\"Companion width\"]').getAttribute('aria-valuenow')==='352'"), 'Keyboard resize failed');
    await click('Focus mode (Ctrl+Shift+F)');
    await until(() => evaluate("document.querySelector('.side').hidden && document.querySelector('.companion').hidden && !!document.querySelector('.plot-figure')"), 'Focus mode lost editor');
    await click('Exit focus mode (Ctrl+Shift+F)');
    await send('Page.navigate', {url:origin + '/#w/' + process.argv[3] + '/resource/' + process.argv[4]});
    await until(() => evaluate("!!document.querySelector('iframe.pdf') && !!document.querySelector('.excerpt')?.textContent"), 'PDF or excerpt missing');
    await evaluate("const p=document.querySelector('.excerpt-picker select');p.selectedIndex=1;p.dispatchEvent(new Event('change',{bubbles:true}))");
    await until(() => evaluate("document.querySelector('.excerpt')?.textContent.includes('squared residuals')"), 'Page 2 extraction missing');
    await evaluate("const el=document.querySelector('.excerpt'); const range=document.createRange();range.selectNodeContents(el);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))");
    await click('Explain selection');
    await until(() => evaluate("document.querySelector('.context').textContent.includes('Page 2') && document.querySelector('.selection p').textContent.includes('squared residuals') && !!document.querySelector('.composer textarea').value"), 'Selection did not reach companion');
    await capture('pdf-companion');
    await send('Page.reload');
    await until(() => evaluate("document.querySelector('.excerpt-picker select')?.selectedIndex===1 && document.querySelector('[aria-label=\"Companion width\"]').getAttribute('aria-valuenow')==='352'"), 'Reader anchor or layout did not persist');
    await click('View preferences');
    await evaluate("const m=[...document.querySelectorAll('dialog select')].at(-1);m.value='Reduced';m.dispatchEvent(new Event('change',{bubbles:true}))");
    await until(() => evaluate("document.documentElement.dataset.motion==='reduced' && getComputedStyle(document.querySelector('.canvas')).animationName==='none'"), 'Reduced motion did not take effect');
    await evaluate("const selects=document.querySelectorAll('dialog select');selects[0].value='light';selects[0].dispatchEvent(new Event('change',{bubbles:true}))");
    await until(() => evaluate("document.documentElement.dataset.theme==='light'"), 'Light theme did not apply');
    const checkContrast = async (selector, min, property = 'color') => {
      const pair = await evaluate(`(() => {
        const el=document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        let parent=el, bg;
        while (parent) {
          bg=getComputedStyle(parent).backgroundColor;
          if (bg.startsWith('rgb(')) break;
          parent=parent.parentElement;
        }
        return [getComputedStyle(el)[${JSON.stringify(property)}],bg];
      })()`);
      assert(pair && pair.every(c => c.startsWith('rgb(')), 'Missing opaque color for ' + selector);
      const [dark,light] = pair.map(c => {
        const [r,g,b] = c.match(/[\d.]+/g).map(v => Number(v)/255).map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4);
        return .2126*r+.7152*g+.0722*b;
      }).sort((a,b) => a-b);
      const ratio=(light+.05)/(dark+.05);
      assert(ratio >= min, selector + ' measured ' + ratio.toFixed(2));
      console.log(selector + ' contrast ' + ratio.toFixed(2) + ':1');
    };
    for (const theme of ['light','dark']) {
      await evaluate(`(() => { const control=document.querySelector('dialog select');control.value=${JSON.stringify(theme)};control.dispatchEvent(new Event('change',{bubbles:true})); })()`);
      await until(() => evaluate('document.documentElement.dataset.theme===' + JSON.stringify(theme)), 'Theme did not update');
      await checkContrast('.excerpt',4.5);
      await checkContrast('.chip',4.5);
      await checkContrast('.composer textarea',3,'borderTopColor');
    }
    await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await evaluate("const motionControl=[...document.querySelectorAll('dialog select')].at(-1);motionControl.value='Balanced';motionControl.dispatchEvent(new Event('change',{bubbles:true}))");
    await until(() => evaluate("document.documentElement.dataset.motion==='balanced' && getComputedStyle(document.querySelector('.canvas')).animationName==='none'"), 'System reduced-motion preference lost');
    await click('Reset workspace layout');
    console.log('Style checks passed. Screenshots written to ' + captureDir);
  }
  console.log('Browser passed workspace navigation, note creation, autosave, reload and Ctrl+K.');
});
