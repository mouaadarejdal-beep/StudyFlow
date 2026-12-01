// The disposable verifier supplies an isolated workspace with two existing files.
import assert from 'node:assert/strict';
import { withBrowser } from './browser.mjs';

const [origin, wid, codeId, noteId, jobId, legacy, empty] = process.argv.slice(2);
await withBrowser(origin, async ({send, evaluate, click, viewport, capture, until, delay}) => {
  const wait = expression => until(() => evaluate(expression), expression);
  const reload = async () => {
    const previous = await evaluate('performance.timeOrigin');
    await send('Page.reload');
    await wait('performance.timeOrigin !== ' + previous);
  };
  const nav = name => click(name, "document.querySelector('.side')");
  const tab = name => click(name, "document.querySelector('.tabbar')");
  const field = (selector, value) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,${JSON.stringify(value)});
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', {bubbles:true}));
  })()`);
  const key = async (key, code=key, modifiers=0) => {
    const vk = {Enter:13, Escape:27, ArrowDown:40, ArrowUp:38, End:35, Home:36, k:75}[key];
    for (const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{type,key,code,modifiers,windowsVirtualKeyCode:vk});
  };
  const pointer = async selector => {
    const {x,y} = await evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    for (const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
  };
  const openPalette = async query => {
    await key('k','KeyK',2);
    await wait("document.activeElement?.getAttribute('role')==='combobox'");
    if (query) await send('Input.insertText',{text:query});
  };
  const activeVisible = "(() => {const s=document.querySelector('.tabbar'), active=s.querySelector('.chosen').getBoundingClientRect(), r=s.getBoundingClientRect();return active.left>=r.left-1 && active.right<=r.right+1 && s.scrollHeight<=s.clientHeight})()";
  const fits = 'document.documentElement.scrollWidth <= innerWidth';
  await viewport(1440,900);
  await send('Page.navigate',{url:origin+'/#w/'+wid+'/note/'+noteId});
  await wait("document.querySelector('.editor')?.value==='Review the normal equation.'");
  await nav('Overview'); await tab('Close Lecture notes');
  await wait("document.querySelector('.canvas').innerText.includes('Python file')");
  await delay(250); await capture('after-overview');
  await nav('Visualizations');await wait("!!document.querySelector('.plot')");
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.plot text')].slice(-4).map(x=>x.textContent)"),['-6','0','6','x']);
  await field('.canvas select','Linear regression'); await field('.canvas label input','1, 3, 5');
  await pointer('.plot-figure summary'); await wait("document.querySelector('.plot-figure details').open"); await nav('Notebook');
  assert.equal(await evaluate("document.querySelector('.canvas').innerText.includes('least_squares')"),false);
  await tab('Visualizations');
  await wait("document.querySelector('.canvas label input')?.value==='1, 3, 5' && document.querySelector('.plot-figure details')?.open");
  await field('.canvas label input','1, broken, 5');
  await wait("document.querySelector('#sample-help')?.textContent.includes('1, 3, 5') && document.querySelector('.canvas .primary').disabled && !document.querySelector('.plot')");
  await field('.canvas label input','1, 3, 5');
  await nav('Overview'); await click('least_squares_residual_analysis.py',"document.querySelector('.canvas')");
  await wait("document.querySelector('.editor')?.value.includes('return x * x')");
  await viewport(1170,800); await wait(activeVisible); await delay(250); await capture('after-tabs');
  assert.equal(await evaluate("document.querySelectorAll('.editor-tab').length"),4);
  for (const [width,height] of [[1440,900],[1024,768],[390,844],[1170,800]]) {
    await viewport(width,height); await wait(fits); await wait(activeVisible);
  }
  await pointer('.editor');await openPalette('Planner');await key('ArrowDown');await key('Enter');
  await wait("document.querySelector('h1').textContent==='Study planner' && document.activeElement===document.querySelector('.canvas') && !document.querySelector('dialog[open]')");
  await tab('least_squares_residual_analysis.py');await wait("!!document.querySelector('.editor')");await pointer('.editor');
  await openPalette('no-matches-for-this-query');await wait("document.querySelector('dialog').textContent.includes('No matching')");
  await key('Enter');await key('Escape');await wait("document.activeElement===document.querySelector('.editor')");
  await openPalette('least_squares');await wait("document.querySelector('[aria-selected=true]')?.textContent.includes('Python file')");
  await key('Enter');await wait("!document.querySelector('dialog[open]')");
  await openPalette('');await key('ArrowUp');
  await wait("document.querySelector('[aria-selected=true]')?.textContent.includes('Create workspace') && document.querySelector('.results').scrollTop>0");
  await key('ArrowDown');await key('Escape');
  await nav('Code lab');await wait("document.querySelector('.canvas .item')?.textContent.includes('Python file')");
  for (const name of ['Library','Revision','Learning path','Exams','Knowledge map']) await nav(name);
  await send('Page.navigate',{url:origin+'/#w/'+wid+'/note/'+noteId});await wait("document.querySelector('h1').textContent==='Lecture notes'");
  await wait("document.querySelectorAll('.editor-tab').length===12");
  for (const [width,height] of [[1440,900],[1024,768],[390,844],[1170,800]]) {
    await viewport(width,height); await wait(fits); await wait(activeVisible);
  }
  await wait(`!document.querySelector('.side').hidden && !document.querySelector('.companion').hidden && !document.querySelector('[aria-label="Scroll tabs left"]').disabled`);
  await pointer('button[aria-label="Scroll tabs left"]');await delay(80);
  assert(await evaluate("document.querySelector('.tabbar').scrollLeft < document.querySelector('.tabbar').scrollWidth-document.querySelector('.tabbar').clientWidth"));
  await evaluate("document.querySelector('.editor-tab[aria-current]').focus()");
  await key('Home');await wait("document.querySelector('h1').textContent==='Numerical methods'");
  await key('End');await wait(activeVisible);await tab('Close Lecture notes');await wait(activeVisible);
  assert(await evaluate("document.activeElement.matches('.editor-tab[aria-current]')"));
  await nav('Visualizations');
  for (const [width,height] of [[1440,900],[1170,800],[1024,768],[390,844]]) {
    await viewport(width,height); await wait(fits); await wait(activeVisible);
    if (width>=1100) await wait("!document.querySelector('.companion').hidden && !document.querySelector('.side').hidden");
    else {
      await pointer('[aria-label="Toggle explorer"]');await wait("document.querySelector('main').inert");
      await pointer('.navgroup button[title="Visualizations"]');await wait("!document.querySelector('main').inert");
      await pointer('[aria-label="Toggle companion"]');await wait("!document.querySelector('.companion').hidden");
      await field('.composer textarea','Draft question');await pointer('[aria-label="Hide companion"]');
      await wait("document.querySelector('.canvas label input')?.value==='1, 3, 5'");
    }
  }
  await viewport(1440,900);await click('View preferences');
  await field('dialog select','light'); await wait("document.documentElement.dataset.theme==='light'");
  await field('dialog label:last-of-type select','Reduced');await wait("document.documentElement.dataset.motion==='reduced'");
  await key('Escape');await nav('Notebook');assert.equal(await evaluate("getComputedStyle(document.querySelector('.canvas')).animationName"),'none');
  await click('View preferences');await field('dialog label:last-of-type select','Balanced');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await key('Escape');
  await nav('Overview');assert.equal(await evaluate("getComputedStyle(document.querySelector('.canvas')).animationName"),'none');
  await click('Add your first module');await wait("document.querySelector('dialog input[name=title]')!==null");
  await field('dialog input[name=title]','Regression');await click('Add module',"document.querySelector('dialog')");
  await wait("!document.querySelector('dialog[open]')");await nav('Overview');await click('Add your first concept');
  await field('dialog input[name=title]','Residuals');await field('dialog input[name=objective]','Measure the fitted error');await click('Save concept');
  await wait("!document.querySelector('dialog[open]')");await click('Study concept');await wait("document.querySelector('h1').textContent==='Residuals'");
  await click('Examples');await delay(250);await nav('Overview');await click('Resume');
  await wait("document.querySelector('h1').textContent==='Residuals' && document.querySelector('.segments .active').textContent==='Examples'");
  await nav('Visualizations');await reload();await wait("document.querySelector('.canvas label input')?.value==='1, 3, 5'");
  await click('Switch workspace');await click('Browser verification',"document.querySelector('dialog')");await nav('Visualizations');
  await wait("document.querySelector('.canvas select')?.value==='Functions'");
  await click('Switch workspace');await click('Numerical methods',"document.querySelector('dialog')");await wait("document.querySelector('.canvas label input')?.value==='1, 3, 5'");
  if (jobId) {
    await field('.compbody label:has(option[value="'+jobId+'"]) select',jobId);
    await wait("document.querySelector('.answer pre')?.textContent.includes('Observation')");
    const top = await evaluate("document.querySelector('.composer').getBoundingClientRect().top");
    await evaluate("document.querySelector('.compbody').scrollTop=80");
    await wait("document.querySelector('.compbody').scrollTop===80");
    const {DatabaseSync} = await import('node:sqlite');
    const db = new DatabaseSync(process.env.STUDYFLOW_V2_DB);
    db.prepare("UPDATE jobs SET partial=partial || ? WHERE wid=? AND id=? AND state='running'").run('\nAdditional observation', wid, jobId);
    db.close();
    await wait("document.querySelector('.answer pre').textContent.includes('Additional observation')");
    assert.equal(await evaluate("document.querySelector('.compbody').scrollTop"),80);
    assert.equal(await evaluate("document.querySelector('.composer').getBoundingClientRect().top"),top);
    await click('Cancel generation');await wait("document.querySelector('.job-state').textContent==='Cancelled'");
    await reload();await wait("document.querySelector('.compbody select option[value="+JSON.stringify(jobId)+"]')!==null");
    await field('.compbody label:has(option[value="'+jobId+'"]) select',jobId);
    await wait("document.querySelector('.answer').innerText.includes('Partial response') && !document.querySelector('.answer').innerText.includes('Save to notes')");
    const history = '.compbody label:has(option[value="'+jobId+'"]) select';
    await field(history,legacy);
    await wait("document.querySelector('.answer details summary')?.textContent==='Original saved response'");
    assert(!(await evaluate("document.querySelector('.answer').innerText")).includes('Original fixture output.'));
    await pointer('.answer details summary');await wait("document.querySelector('.answer').innerText.includes('Original fixture output.')");
    await pointer('.answer details:last-child summary');await wait("document.querySelector('.answer').innerText.includes('Original source fixture.')");
    await field(history,empty);await wait("document.querySelector('.answer').innerText.includes('No final answer was saved.')");
    assert(!(await evaluate("document.querySelector('.answer').innerText")).includes('unpublished'));
  }
  console.log('Workbench interaction checks passed at 1440, 1170, 1024 and 390 px.');
});
