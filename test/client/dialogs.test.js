import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import harness from './harness.cjs';
import fixtures from './fixtures.cjs';

// Every test stops after 15 s: a hang turns red instead of holding up the whole run.
const it = (name, fn) => test(name, { timeout: 15000 }, fn);

const { createEnv } = harness;
let env;
beforeEach(async () => { env = createEnv(); });
afterEach(async () => { await env.dispose(); });

const callsTo = (route) => env.calls.filter((call) => call.route === '/api/dsh-workflows/' + route);
const dialog = () => env.q('.dwf-dialog');
const field = (name) => env.q('[data-arg="' + name + '"]');
const openDetail = async (name = 'code-review') => { await env.mount(); await env.click(env.row(name)); };
const openRun = async () => { await openDetail(); await env.click(env.button('运行', env.q('.dwf-detail'))); };
const okRun = { json: { ok: true, runId: 'run-9', jobId: 'job-9', sessionId: 's-new' } };

it('the run dialog builds its form from the argument declarations, prefilled with defaults', async () => {
  await openRun();
  const box = dialog();
  assert.equal(box.getAttribute('role'), 'dialog');
  assert.equal(box.getAttribute('aria-modal'), 'true');
  assert.ok(box.getAttribute('aria-labelledby'));
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '运行「code-review」');
  assert.match(env.text(env.q('.dwf-dialogIntro')), /会在项目的新会话里运行/);
  assert.ok(env.q('.dwf-dialogHeader button[aria-label="关闭对话框"]'));

  assert.deepEqual(env.qa('[data-arg]', box).map((input) => [input.dataset.arg, input.tagName.toLowerCase(), input.type, input.value]), [
    ['focus', 'input', 'text', ''],
    ['maxRounds', 'input', 'number', '2'],
    ['strict', 'select', 'select-one', 'false'],
    ['tags', 'textarea', 'textarea', ''],
  ]);
  const focus = field('focus');
  assert.equal(env.text(env.q('label[for="dwf-arg-focus"]')), 'focus*string');
  assert.equal(focus.getAttribute('aria-describedby'), 'dwf-arg-focus-hint');
  assert.equal(env.text(env.q('#dwf-arg-focus-hint')), 'What to look at');
  assert.equal(env.text(env.q('label[for="dwf-arg-maxRounds"]')), 'maxRoundsnumber');
  assert.deepEqual(env.qa('option', field('strict')).map((option) => option.value), ['', 'true', 'false']);
  assert.ok(env.document.activeElement === field('focus'), 'focus lands on the first argument');
  assert.deepEqual(env.qa('.dwf-dialogFooter button', box).map((button) => button.textContent), ['取消', '运行']);
  assert.equal(callsTo('run').length, 0);
});

it('a missing required argument blocks the submit, names the field and moves focus to it', async () => {
  await openRun();
  await env.submit(env.q('#dwf-run-form'));
  assert.equal(callsTo('run').length, 0, 'nothing is sent');
  assert.equal(env.text(env.q('#dwf-arg-focus-error')), '「focus」是必填项');
  assert.equal(field('focus').getAttribute('aria-invalid'), 'true');
  assert.equal(field('focus').getAttribute('aria-describedby'), 'dwf-arg-focus-hint dwf-arg-focus-error');
  assert.equal(env.text(env.q('.dwf-formAlert')), '请先修正标红的参数。');
  assert.ok(env.document.activeElement === field('focus'));
  assert.equal(field('maxRounds').hasAttribute('aria-invalid'), false, 'optional fields stay clean');
  // Typing clears the field error.
  await env.type(field('focus'), 'auth');
  assert.equal(field('focus').hasAttribute('aria-invalid'), false);
  assert.ok(env.q('#dwf-arg-focus-error') === null);
});

it('number and json arguments are validated and converted before the request', async () => {
  await openRun();
  await env.type(field('focus'), 'auth');
  await env.type(field('maxRounds'), '1e999');
  assert.equal(field('maxRounds').value, '', 'a number control drops a value that is not finite');
  await env.type(field('tags'), '{bad json');
  await env.submit(env.q('#dwf-run-form'));
  assert.equal(callsTo('run').length, 0);
  assert.ok(env.q('#dwf-arg-maxRounds-error') === null, 'an empty optional number is simply left out');
  assert.equal(env.text(env.q('#dwf-arg-tags-error')), '「tags」不是合法的 JSON');
  assert.ok(env.q('#dwf-arg-focus-error') === null);

  await env.type(field('maxRounds'), '3'); // a number control only ever yields a plain number string
  await env.type(field('tags'), '{"a":1,"b":[true,null]}');
  await env.type(field('strict'), 'true');
  await env.click(env.button('运行', dialog()));
  const sent = callsTo('run');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'POST');
  assert.equal(sent[0].headers['content-type'], 'application/json');
  assert.equal(sent[0].headers.accept, 'application/json');
  assert.deepEqual(sent[0].body, {
    cwd: fixtures.ROOT,
    name: 'code-review',
    args: { focus: 'auth', maxRounds: 3, strict: true, tags: { a: 1, b: [true, null] } },
  });
});

it('a required number argument has to be given; decimals and exponents become real numbers', async () => {
  env.setRoute('get', () => ({ json: { ...fixtures.listReview, args: { level: { type: 'number', required: true }, scale: { type: 'number' } } } }));
  await openDetail();
  await env.click(env.button('运行', env.q('.dwf-detail')));
  await env.type(field('level'), '1e999');
  await env.submit(env.q('#dwf-run-form'));
  assert.equal(callsTo('run').length, 0);
  assert.equal(env.text(env.q('#dwf-arg-level-error')), '「level」是必填项');
  await env.type(field('level'), '2.5e1');
  await env.type(field('scale'), '1e-3');
  await env.submit(env.q('#dwf-run-form'));
  assert.deepEqual(callsTo('run')[0].body, { cwd: fixtures.ROOT, name: 'code-review', args: { level: 25, scale: 0.001 } });
});

it('empty optional arguments are left out so the Host applies their defaults', async () => {
  await openRun();
  await env.type(field('focus'), '  auth  ');
  await env.type(field('maxRounds'), '');
  await env.type(field('strict'), '');
  await env.click(env.button('运行', dialog()));
  assert.deepEqual(callsTo('run')[0].body, { cwd: fixtures.ROOT, name: 'code-review', args: { focus: 'auth' } });
});

it('a workflow without arguments runs straight from the dialog', async () => {
  await openDetail('lint-all');
  await env.click(env.button('运行', env.q('.dwf-detail')));
  assert.match(env.text(dialog()), /这个工作流没有参数，直接运行即可。/);
  assert.equal(env.qa('[data-arg]', dialog()).length, 0);
  await env.click(env.button('运行', dialog()));
  assert.deepEqual(callsTo('run')[0].body, { cwd: fixtures.ROOT, name: 'lint-all', args: {} });
  assert.equal(callsTo('run')[0].method, 'POST');
});

it('a Host refusal keeps the dialog open with its message; the user can fix and resubmit', async () => {
  env.setRoute('run', () => ({ status: 400, json: { error: { code: 'invalid_args', message: '缺少必填参数：focus' } } }));
  await openRun();
  await env.type(field('focus'), 'auth');
  await env.click(env.button('运行', dialog()));
  assert.ok(dialog(), 'dialog stays');
  const alert = env.q('.dwf-dialog .dwf-errorBox');
  assert.equal(alert.getAttribute('role'), 'alert');
  assert.match(env.text(alert), /启动失败/);
  assert.match(env.text(alert), /缺少必填参数：focus/);
  assert.equal(env.text(env.q('.dwf-errorBoxCode')), 'invalid_args');
  assert.equal(env.button('运行', dialog()).disabled, false, 'busy state cleared');
  env.setRoute('run', () => okRun);
  await env.click(env.button('运行', dialog()));
  assert.equal(callsTo('run').length, 2);
  assert.ok(dialog() === null);
});

it('a successful run shows 已启动 and opens the Session the Host created', async () => {
  env.setRoute('run', () => okRun);
  await openRun();
  await env.type(field('focus'), 'auth');
  await env.click(env.button('运行', dialog()));
  assert.ok(dialog() === null);
  assert.match(env.text(env.q('.dwf-toast')), /^已启动/);
  assert.equal(env.openCalls.length, 0, 'the notice paints first');
  assert.equal(await env.waitFor(() => env.openCalls.length === 1), true);
  assert.deepEqual(env.openCalls, ['s-new']);
  assert.ok(env.q('.dwf-detail') !== null, 'the detail is still open underneath until the host navigates away');
});

it('when the Session cannot be opened the page stays and says why', async () => {
  env = createEnv({ uiWorkspace: 'throw' });
  env.setRoute('run', () => okRun);
  await openRun();
  await env.type(field('focus'), 'auth');
  await env.click(env.button('运行', dialog()));
  assert.equal(await env.waitFor(() => env.q('.dwf-toast--error') !== null), true);
  assert.equal(env.text(env.q('.dwf-toast--error')), '打不开会话：sessions.retain: unknown session s-new');
  assert.ok(env.q('.dwf-detail'), 'the page is still there');
  await env.click(env.q('.dwf-toast button'));
  assert.ok(env.q('.dwf-toast') === null, 'dismissable');
});

it('Escape closes the dialog but leaves the detail, and focus returns to the trigger', async () => {
  await openRun();
  const trigger = env.button('运行', env.q('.dwf-detail'));
  await env.press(dialog(), 'Escape');
  assert.ok(dialog() === null);
  assert.ok(env.q('.dwf-detail'), 'Escape in the dialog does not also close the detail');
  assert.ok(env.document.activeElement === trigger);
  await env.click(trigger);
  assert.ok(dialog());
  await env.click(env.q('.dwf-dialogHeader button'));
  assert.ok(dialog() === null);
  assert.ok(env.document.activeElement === trigger);
});

it('Tab and Shift+Tab cycle inside the modal', async () => {
  await openRun();
  const nodes = env.qa('.dwf-dialog button, .dwf-dialog input, .dwf-dialog select, .dwf-dialog textarea')
    .filter((node) => !node.disabled);
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  last.focus();
  await env.press(last, 'Tab');
  assert.ok(env.document.activeElement === first, 'Tab on the last control wraps to the first');
  await env.press(first, 'Tab', { shiftKey: true });
  assert.ok(env.document.activeElement === last, 'Shift+Tab on the first control wraps to the last');
  await env.press(env.q('.dwf-dialog'), 'Tab', { shiftKey: true });
  assert.ok(env.document.activeElement === last, 'Shift+Tab on the panel itself goes to the last control');
});

it('clicking the backdrop closes the dialog', async () => {
  await openRun();
  await env.act(async () => { env.q('.dwf-overlay').dispatchEvent(new env.win.MouseEvent('mousedown', { bubbles: true, cancelable: true })); });
  assert.ok(dialog() === null);
});

it('delete asks for confirmation first and the request carries only cwd and name', async () => {
  env.setRoute('delete', () => ({ json: { ok: true, path: fixtures.ROOT + '/.dsh/workflows/code-review.dwf.js' } }));
  await openDetail();
  await env.click(env.button('删除', env.q('.dwf-detail')));
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '删除工作流「code-review」？');
  assert.match(env.text(dialog()), /下面的文件会被删除，已有的运行记录会保留/);
  assert.equal(env.text(env.q('.dwf-deletePath')), fixtures.ROOT + '/.dsh/workflows/code-review.dwf.js');
  assert.deepEqual(env.qa('.dwf-dialogFooter button').map((button) => button.textContent), ['取消', '删除']);
  assert.ok(env.document.activeElement === env.button('取消', dialog()), 'a destructive confirm starts on 取消');

  await env.click(env.button('取消', dialog()));
  assert.ok(dialog() === null);
  assert.equal(callsTo('delete').length, 0, 'cancel sends nothing');
  assert.ok(env.q('.dwf-detail'), 'the workflow is still selected');

  await env.click(env.button('删除', env.q('.dwf-detail')));
  await env.click(env.button('删除', dialog()));
  const sent = callsTo('delete');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'POST');
  assert.deepEqual(sent[0].body, { cwd: fixtures.ROOT, name: 'code-review' });
  assert.ok(dialog() === null);
  assert.ok(env.q('.dwf-detail') === null, 'the deleted workflow is deselected');
  assert.equal(callsTo('list').length, 2, 'the list reloads');
  assert.equal(env.text(env.q('.dwf-toast')), '已删除 code-review');
  assert.ok(env.document.activeElement === env.q('h1'), 'focus lands on the page heading');
});

it('a failed delete keeps the confirmation open with the Host message and can be retried', async () => {
  env.setRoute('delete', () => ({ status: 403, json: { error: { code: 'forbidden_path', message: 'refusing to delete outside the workflow directories' } } }));
  await openDetail();
  await env.click(env.button('删除', env.q('.dwf-detail')));
  await env.click(env.button('删除', dialog()));
  assert.ok(dialog(), 'still open after the failure');
  assert.match(env.text(env.q('.dwf-dialog .dwf-errorBox')), /refusing to delete outside the workflow directories/);
  assert.equal(env.text(env.q('.dwf-dialog .dwf-errorBoxCode')), 'forbidden_path');
  assert.ok(env.q('.dwf-detail'));
  env.setRoute('delete', () => ({ json: { ok: true, path: 'x' } }));
  await env.click(env.button('删除', dialog()));
  assert.equal(callsTo('delete').length, 2);
  assert.ok(dialog() === null);
});

it('the create dialog requires a brief and hands it to the Host, then opens the new Session', async () => {
  env.setRoute('create', () => ({ json: { ok: true, sessionId: 's-created' } }));
  await env.mount();
  await env.click(env.button('新建'));
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '新建工作流');
  assert.match(env.text(env.q('.dwf-dialogIntro')), /Agent 会在项目的新会话里写好脚本并试跑/);
  assert.ok(env.document.activeElement === env.q('#dwf-create-brief'));
  await env.submit(env.q('#dwf-create-form'));
  assert.equal(callsTo('create').length, 0);
  assert.equal(env.text(env.q('#dwf-create-error')), '请先写下需求');
  assert.equal(env.q('#dwf-create-brief').getAttribute('aria-invalid'), 'true');
  await env.type(env.q('#dwf-create-brief'), '  审查当前改动，按重点列出问题  ');
  assert.ok(env.q('#dwf-create-error') === null);
  await env.click(env.button('开始', dialog()));
  const sent = callsTo('create');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'POST');
  assert.deepEqual(sent[0].body, { cwd: fixtures.ROOT, brief: '审查当前改动，按重点列出问题' });
  assert.ok(dialog() === null);
  assert.match(env.text(env.q('.dwf-toast')), /已交给 Agent/);
  assert.equal(await env.waitFor(() => env.openCalls.length === 1), true);
  assert.deepEqual(env.openCalls, ['s-created']);
});

it('a failed create shows the Host message inside the dialog', async () => {
  env.setRoute('create', () => ({ status: 500, json: { error: { code: 'internal', message: 'sessionController unavailable' } } }));
  await env.mount();
  await env.click(env.button('新建'));
  await env.type(env.q('#dwf-create-brief'), 'make tea');
  await env.click(env.button('开始', dialog()));
  assert.ok(dialog());
  assert.match(env.text(env.q('.dwf-dialog .dwf-errorBox')), /没能启动新会话/);
  assert.match(env.text(env.q('.dwf-dialog .dwf-errorBox')), /sessionController unavailable/);
  assert.equal(env.openCalls.length, 0);
});

it('promote posts and reports the new path; an `exists` refusal shows the Host message with a retry', async () => {
  env.setRoute('promote', ({ body }) => ({ status: 409, json: { error: { code: 'exists', message: 'global already has ' + body.name } } }));
  await openDetail();
  assert.equal(callsTo('list').length, 1);
  await env.click(env.button('提升为全局'));
  assert.deepEqual(callsTo('promote')[0].body, { cwd: fixtures.ROOT, name: 'code-review' });
  const alert = env.q('.dwf-detail .dwf-errorBox');
  assert.match(env.text(alert), /操作失败/);
  assert.match(env.text(alert), /global already has code-review/);
  assert.equal(env.text(env.q('.dwf-errorBoxCode')), 'exists');
  assert.equal(env.button('提升为全局').disabled, false);
  env.setRoute('promote', () => ({ json: { ok: true, path: 'C:/Users/example/.dsh/workflows/code-review.dwf.js' } }));
  await env.click(env.button('重试', alert));
  assert.equal(callsTo('promote').length, 2);
  assert.equal(env.text(env.q('.dwf-toast')), '已复制到全局：C:/Users/example/.dsh/workflows/code-review.dwf.js');
  assert.equal(callsTo('list').length, 2, 'the list reloads to show the global copy');
  assert.ok(env.q('.dwf-detail .dwf-errorBox') === null);
});

it('running a shadowed global workflow sends scope: global and says which copy runs', async () => {
  env.setRoute('run', () => okRun);
  await openDetail();
  const shadowed = env.qa('.dwf-row')[4];
  await env.click(shadowed);
  await env.click(env.button('运行', env.q('.dwf-detail')));
  assert.equal(env.text(env.q('.dwf-dialogIntro')), '运行的是全局的那一份，项目里的同名工作流不会被用到。');
  await env.type(field('focus'), 'auth');
  await env.click(env.button('运行', dialog()));
  // The prefilled defaults travel with the request; `scope` names the shadowed global copy.
  assert.deepEqual(callsTo('run')[0].body, { cwd: fixtures.ROOT, name: 'code-review', args: { focus: 'auth', maxRounds: 2, strict: false }, scope: 'global' });
});

it('ordinary workflows send no scope, so the Host applies its project-first rule', async () => {
  env.setRoute('run', () => okRun);
  await openDetail();
  await env.click(env.button('运行', env.q('.dwf-detail')));
  assert.equal(env.text(env.q('.dwf-dialogIntro')), '会在项目的新会话里运行，进度和结果都在那个会话里。');
  await env.type(field('focus'), 'auth');
  await env.click(env.button('运行', dialog()));
  assert.equal('scope' in callsTo('run')[0].body, false);
});

it('deleting a shadowed global workflow names the global copy and sends scope: global', async () => {
  env.setRoute('delete', () => ({ json: { ok: true, path: 'C:/Users/example/.dsh/workflows/code-review.dwf.js', scope: 'global' } }));
  await openDetail();
  await env.click(env.qa('.dwf-row')[4]);
  await env.click(env.button('删除', env.q('.dwf-detail')));
  assert.match(env.text(dialog()), /这是全局的那一份；项目里的同名工作流不受影响。/);
  assert.equal(env.text(env.q('.dwf-deletePath')), 'C:/Users/example/.dsh/workflows/code-review.dwf.js');
  await env.click(env.button('删除', dialog()));
  assert.deepEqual(callsTo('delete')[0].body, { cwd: fixtures.ROOT, name: 'code-review', scope: 'global' });
  // The project workflow of the same name is still listed after the reload.
  await env.flush();
  assert.equal(env.row('code-review').querySelector('.dwf-tag').textContent, '项目');
});

// ---- 在对话里修订 (CONTRACT §9.4) -------------------------------------------------------------
const reviseArea = () => env.q('#dwf-revise-brief');
const openRevise = async (name = 'code-review', label = '在对话里修订') => { await openDetail(name); await env.click(env.button(label, env.q('.dwf-detail'))); };

it('the revise dialog is optional to fill in: empty or whitespace sends the first sentence only', async () => {
  env.setRoute('create', () => ({ json: { ok: true, sessionId: 's-revise' } }));
  await openRevise();
  const box = dialog();
  assert.equal(box.getAttribute('role'), 'dialog');
  assert.equal(box.getAttribute('aria-modal'), 'true');
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '修订工作流「code-review」');
  assert.match(env.text(env.q('.dwf-dialogIntro')), /不填也可以，前半句会照发/);
  assert.equal(env.text(env.q('label[for="dwf-revise-brief"]')), '要改什么？可不填');
  assert.equal(reviseArea().hasAttribute('aria-invalid'), false, 'no required mark');
  assert.deepEqual(env.qa('.dwf-dialogFooter button', box).map((button) => button.textContent), ['取消', '开始']);
  await env.submit(env.q('#dwf-revise-form'));
  assert.equal(callsTo('create').length, 1, 'an empty supplement is submitted right away');
  assert.equal(callsTo('create')[0].body.brief, '请修订工作流「code-review」（' + fixtures.listReview.path + '）');
  assert.equal(await env.waitFor(() => env.openCalls.length === 1), true);
  assert.deepEqual(env.openCalls, ['s-revise']);
});

it('whitespace around the supplement is trimmed and newlines inside it are kept', async () => {
  env.setRoute('create', () => ({ json: { ok: true, sessionId: 's-revise' } }));
  await openRevise();
  await env.type(reviseArea(), "  先加参数\n再补说明  ");
  await env.click(env.button('开始', dialog()));
  assert.equal(callsTo('create')[0].body.brief, '请修订工作流「code-review」（' + fixtures.listReview.path + '）：先加参数\n再补说明');
});

it('a failed revise keeps the dialog and the typed supplement with the Host message', async () => {
  env.setRoute('create', () => ({ status: 503, json: { error: { code: 'unavailable', message: 'sessionController is not mounted' } } }));
  await openRevise();
  await env.type(reviseArea(), '加一个开关');
  await env.click(env.button('开始', dialog()));
  assert.ok(dialog(), 'still open');
  const alert = env.q('.dwf-dialog .dwf-errorBox');
  assert.match(env.text(alert), /没能启动新会话/);
  assert.match(env.text(alert), /sessionController is not mounted/);
  assert.equal(env.text(alert.querySelector('.dwf-errorBoxCode')), 'unavailable');
  assert.equal(reviseArea().value, '加一个开关', 'the text stays');
  assert.equal(env.button('开始', dialog()).disabled, false, 'busy state cleared');
  assert.equal(env.openCalls.length, 0);
  env.setRoute('create', () => ({ json: { ok: true, sessionId: 's-revise' } }));
  await env.click(env.button('开始', dialog()));
  assert.equal(callsTo('create').length, 2);
  assert.equal(callsTo('create')[1].body.brief, '请修订工作流「code-review」（' + fixtures.listReview.path + '）：加一个开关');
});

it('Escape closes the revise dialog, leaves the detail and returns focus to its trigger', async () => {
  await openRevise();
  const trigger = env.button('在对话里修订', env.q('.dwf-detail'));
  await env.press(dialog(), 'Escape');
  assert.ok(dialog() === null);
  assert.ok(env.q('.dwf-detail'));
  assert.ok(env.document.activeElement === trigger);
  assert.equal(callsTo('create').length, 0);
});

it('the revise dialog follows the UI language', async () => {
  env = createEnv({ lang: 'en' });
  await openRevise('code-review', 'Revise in chat');
  assert.equal(env.text(env.q('.dwf-dialogTitle')), 'Revise workflow \u201ccode-review\u201d');
  assert.equal(env.text(env.q('label[for="dwf-revise-brief"]')), 'What should change?optional');
  assert.deepEqual(env.qa('.dwf-dialogFooter button', dialog()).map((button) => button.textContent), ['Cancel', 'Start']);
  assert.equal(env.text(env.q('.dwf-briefPreview')), '请修订工作流「code-review」（' + fixtures.listReview.path + '）', 'the brief itself stays in the language the Host asked for');
});