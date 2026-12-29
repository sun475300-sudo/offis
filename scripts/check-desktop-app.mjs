/**
 * 설치한 데스크톱 앱을 실제로 실행해 확인한다. GitHub 검사(.github/workflows/ci.yml)에서 쓴다.
 * 실제 AI는 호출하지 않는다.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { _electron } from 'playwright-core';

// 앱의 AI 설정 파일을 가짜 값으로 바꾸므로 평소 쓰는 PC에서는 실행하지 않는다.
if (!process.env.CI) throw new Error('이 확인은 GitHub 검사에서만 실행합니다.');

const executablePath = process.argv[2];
// 그래픽 카드가 없는 Linux에서는 소프트웨어 WebGL을 켜야 PixiJS 화면이 시작된다. Windows는 스스로 대신한다.
const args = process.platform === 'linux' ? ['--no-sandbox', '--enable-unsafe-swiftshader'] : [];

async function open() {
  const app = await _electron.launch({ executablePath, args });
  const page = await app.firstWindow();
  await page.click('#open-dashboard');
  await page.waitForSelector('#task-request-text');
  assert.equal(page.url(), 'http://127.0.0.1:43180/');
  return { app, page };
}

// 두 단계로 나누는 계획을 먼저 돌려주고, 그다음부터 본문을 돌려주는 가짜 AI 서버
const ai = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const isPlan = JSON.parse(body).messages[0].content.includes('JSON 객체만 반환');
  const content = isPlan ? JSON.stringify({ reasoning: '작성 후 검토', tasks: [
    { id: 'step-1', agent: 'pm', task: '초안 작성', priority: 1, dependencies: [] },
    { id: 'step-2', agent: 'qa', task: '누락 검토', priority: 1, dependencies: ['step-1'] },
  ] }) : '가짜 AI 응답';
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
});
await new Promise(resolve => ai.listen(0, '127.0.0.1', resolve));

let { app, page } = await open();
const envFile = path.join(await app.evaluate(({ app: main }) => main.getPath('userData')), '.env');
assert.ok(existsSync(envFile), '첫 실행 때 설정 파일이 생겨야 한다');
const opened = await app.evaluate(({ Menu, shell }) => {
  let target;
  shell.showItemInFolder = file => { target = file; };
  Menu.getApplicationMenu().items.flatMap(item => item.submenu.items).find(item => item.label === 'AI 설정 파일 위치 열기').click();
  return target;
});
assert.equal(opened, envFile);
await app.close();
console.log('첫 실행, 설정 파일, 메뉴 확인:', envFile);

const settings = { OFFIS_LLM_PROVIDER: 'openai', OFFIS_LLM_MODEL: 'fake-model', OPENAI_API_KEY: 'fake-key', OFFIS_LLM_ENDPOINT: `http://127.0.0.1:${ai.address().port}/` };
writeFileSync(envFile, readFileSync(envFile, 'utf8').replace(/^(\w+)=.*$/gm, (line, name) => name in settings ? `${name}=${settings[name]}` : line));
({ app, page } = await open());
await page.locator('#connection-status', { hasText: 'fake-model' }).waitFor();
await page.selectOption('#execution-mode', 'live');
await page.fill('#task-request-text', '설치한 앱 시험');
await page.click('#btn-task-submit');
await page.locator('.task-card[data-status=completed]').nth(1).waitFor();
console.log('업무 실행 확인');

const second = spawn(executablePath, args, { stdio: 'ignore' });
const code = await new Promise(resolve => {
  const timer = setTimeout(() => { second.kill(); resolve('15초 안에 끝나지 않음'); }, 15000);
  second.on('exit', exitCode => { clearTimeout(timer); resolve(exitCode); });
});
assert.equal(code, 0, '앱을 하나 더 실행하면 새 앱은 바로 끝나야 한다');
assert.equal(app.windows().length, 1);
console.log('중복 실행 확인');
await app.close();

({ app, page } = await open());
await page.locator('.task-card[data-status=completed]').nth(1).waitFor();
console.log('다시 켠 뒤 기록 확인:', await page.locator('.task-card').count(), '건');
await app.close();
ai.close();
