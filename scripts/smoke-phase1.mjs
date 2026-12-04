import { _electron as electron, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url),
  { createS3Fixture } = require('../tests/s3-fixture.cjs'),
  { minimalPdf } = require('../tests/pdf-fixture.cjs');
const server = await createS3Fixture(),
  testRoot = path.resolve('.desktop-smoke');
await fs.mkdir(testRoot, { recursive: true });
const data = await fs.mkdtemp(path.join(testRoot, 'phase1-desktop-'));
server.objects.set('paper.pdf', minimalPdf());
server.attributes.set('paper.pdf', { 'content-type': 'application/pdf' });
server.objects.set(
  'tiny.png',
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1cAAAAASUVORK5CYII=',
    'base64',
  ),
);
const log = Buffer.from('HEAD\n' + 'x'.repeat(1100000) + '\nTAIL');
server.objects.set('big.log', log);
server.attributes.set('big.log', { 'content-type': 'text/plain' });
const wav = Buffer.alloc(1644);
wav.write('RIFF');
wav.writeUInt32LE(1636, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24);
wav.writeUInt32LE(16000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(1600, 40);
server.objects.set('sample.wav', wav);
server.attributes.set('sample.wav', { 'content-type': 'audio/wav' });
await fs.writeFile(
  path.join(data, 'cli-credentials'),
  '[phase1]\naws_access_key_id=cli-key\naws_secret_access_key=cli-secret-never-render\naws_session_token=cli-token-never-render\n',
);
await fs.writeFile(
  path.join(data, 'cli-config'),
  `[profile phase1]\nregion=us-east-1\nendpoint_url=${server.endpoint}\n`,
);
const env = { ...process.env, OSS_DESK_SMOKE: '1', OSS_DESK_TEST_DATA: data };
delete env.ELECTRON_RUN_AS_NODE;
delete env.OSS_DESK_DEV_URL;
let app;
try {
  app = await electron.launch({ args: ['tests/desktop-entry.cjs'], env, timeout: 60000 });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.waitForSelector('.file-list-area');
  const connection = await page.evaluate(
    (endpoint) =>
      window.ossDesk.saveConnection({
        name: 'Phase1 S3',
        provider: 's3',
        endpoint,
        region: 'us-east-1',
        bucket: '',
        accessKeyId: 'fixture-key',
        accessKeySecret: 'fixture-secret',
        forcePathStyle: true,
        allowInsecure: true,
        remember: true,
      }),
    server.endpoint,
  );
  const input = { connectionId: connection.id, bucket: server.bucket };
  const searched = await page.evaluate(
    (input) => window.ossDesk.list({ ...input, prefix: '', query: 'folder' }),
    input,
  );
  assert.ok(searched.objects.some((item) => item.key === 'folder/' && item.kind === 'folder'));
  const mediaGrant = await page.evaluate(
    (input) => window.ossDesk.feature('object:preview-url', { ...input, key: 'sample.wav' }),
    input,
  );
  const range = await page.evaluate(async (url) => {
    const response = await fetch(url, { headers: { Range: 'bytes=0-15' } });
    return {
      status: response.status,
      range: response.headers.get('Content-Range'),
      body: Array.from(new Uint8Array(await response.arrayBuffer())),
    };
  }, mediaGrant.url);
  assert.equal(range.status, 206);
  assert.equal(range.range, `bytes 0-15/${wav.length}`);
  assert.deepEqual(range.body, [...wav.subarray(0, 16)]);
  const forbidden = await page.evaluate(async () => {
    const response = await fetch('ossdesk-media://preview/unknown');
    return response.status;
  });
  assert.equal(forbidden, 403);
  await page.reload();
  await page.locator('.connection-expand').filter({ hasText: 'Phase1 S3' }).click();
  await page
    .locator('.connection-tree')
    .getByRole('button', { name: server.bucket, exact: true })
    .first()
    .click();
  await expect(page.getByRole('button', { name: 'paper.pdf', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'paper.pdf', exact: true }).click();
  await expect(page.locator('.pdf-preview')).toContainText('1 / 1');
  await expect
    .poll(() => page.locator('.pdf-preview canvas').evaluate((canvas) => canvas.width))
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'sample.wav', exact: true }).click();
  await expect(page.locator('.media-preview audio')).toBeVisible();
  await expect
    .poll(() => page.locator('audio').evaluate((audio) => audio.readyState))
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'big.log', exact: true }).click();
  await page.getByRole('button', { name: '预览末尾 64 KB（Tail）', exact: true }).click();
  await expect(page.locator('.preview-content .text-preview')).toContainText('TAIL');
  assert.ok((await page.locator('.preview-content .text-preview').textContent()).length <= 65536);
  await page.getByRole('button', { name: '网格视图', exact: true }).click();
  await expect(page.locator('[data-object-key="tiny.png"] .thumbnail img')).toBeVisible();
  await page.getByRole('button', { name: '列表视图', exact: true }).click();
  await page.getByRole('button', { name: 'hello.json', exact: true }).click();
  await page.getByRole('button', { name: '编辑文本', exact: true }).click();
  await page
    .getByRole('textbox', { name: '在线文本内容', exact: true })
    .fill('{"edited":"native IPC"}');
  await page.getByRole('button', { name: '预览修改', exact: true }).click();
  await page.getByRole('checkbox', { name: /确认替换当前内容/ }).check();
  await page.getByRole('button', { name: '确认保存文本', exact: true }).click();
  await expect(page.locator('.preview-content .text-preview')).toContainText('native IPC');
  assert.equal(server.objects.get('hello.json').toString(), '{"edited":"native IPC"}');
  console.log(
    'Phase 1 desktop: restricted media ranges, PDF worker, audio metadata, large-text tail, thumbnails and conditional text editing passed.',
  );
  await page.getByRole('button', { name: '管理属性、版本与归档', exact: true }).click();
  await page.getByRole('button', { name: '权限', exact: true }).click();
  await page.getByRole('combobox', { name: '对象 ACL', exact: true }).selectOption('public-read');
  await page.getByRole('button', { name: '预览权限修改', exact: true }).click();
  await page.getByRole('checkbox', { name: '确认修改对象权限', exact: true }).check();
  await page.getByRole('button', { name: '确认保存权限', exact: true }).click();
  await expect(page.locator('dialog [role="status"]')).toContainText('对象权限已保存');
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '分享文件', exact: true }).click();
  await page.getByRole('combobox', { name: '链接有效期', exact: true }).selectOption('0');
  await page.getByRole('spinbutton', { name: '自定义有效期', exact: true }).fill('2');
  await page.getByRole('combobox', { name: '有效期单位', exact: true }).selectOption('60');
  await page.getByRole('checkbox', { name: '强制浏览器下载', exact: true }).check();
  await page.getByRole('textbox', { name: '分享下载文件名', exact: true }).fill('导出.json');
  await page.getByRole('button', { name: '生成链接', exact: true }).click();
  await expect(page.getByRole('img', { name: '分享链接二维码' })).toBeVisible();
  const downloadUrl = new URL(
    await page.getByRole('textbox', { name: '签名下载链接' }).inputValue(),
  );
  assert.equal(downloadUrl.searchParams.get('X-Amz-Expires'), '120');
  assert.ok(downloadUrl.searchParams.get('response-content-disposition').includes('attachment'));
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '分享文件', exact: true }).click();
  await page.getByRole('combobox', { name: '分享方式', exact: true }).selectOption('PUT');
  await page
    .getByRole('textbox', { name: '上传链接目标路径', exact: true })
    .fill('native-signed-upload.txt');
  await page
    .getByRole('textbox', { name: '上传链接 Content-Type', exact: true })
    .fill('text/plain');
  await page.getByRole('button', { name: '生成链接', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'curl 上传示例' })).toContainText('If-None-Match');
  const uploadUrl = await page.getByRole('textbox', { name: '签名上传链接' }).inputValue();
  const headers = { 'Content-Type': 'text/plain', 'If-None-Match': '*' };
  assert.equal((await fetch(uploadUrl, { method: 'PUT', headers, body: 'first' })).status, 200);
  assert.equal((await fetch(uploadUrl, { method: 'PUT', headers, body: 'second' })).status, 412);
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '当前存储桶设置', exact: true }).click();
  await page.getByRole('button', { name: 'CORS', exact: true }).click();
  await page.getByRole('button', { name: 'JSON 源码', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Bucket 配置', exact: true })
    .fill(
      '[{"allowedOrigins":["https://example.com"],"allowedMethods":["GET"],"allowedHeaders":[],"exposeHeaders":[],"maxAgeSeconds":60}]',
    );
  await page.getByRole('button', { name: '预览更改', exact: true }).click();
  assert.equal(server.bucketCors.size, 0);
  await page.getByRole('button', { name: '确认执行', exact: true }).click();
  await expect(page.locator('dialog [role="status"]')).toContainText('操作已完成');
  assert.equal(server.bucketCors.size, 1);
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  const created = await page.evaluate(
    (input) =>
      window.ossDesk.feature('bucket:prepare', {
        ...input,
        bucket: 'native-new-bucket',
        kind: 'create',
        values: { acl: 'private' },
      }),
    input,
  );
  await page.evaluate((planId) => window.ossDesk.feature('bucket:execute', { planId }), created.id);
  assert.ok(server.bucketObjects.has('native-new-bucket'));
  const deleted = await page.evaluate(
    (input) =>
      window.ossDesk.feature('bucket:prepare', {
        ...input,
        bucket: 'native-new-bucket',
        kind: 'delete',
        values: {},
      }),
    input,
  );
  await page.evaluate(
    (planId) =>
      window.ossDesk.feature('bucket:execute', { planId, confirmation: 'native-new-bucket' }),
    deleted.id,
  );
  assert.ok(!server.bucketObjects.has('native-new-bucket'));
  server.uploads.set('native-orphan', { key: 'orphan.bin', parts: new Map() });
  server.uploads.set('native-in-use', { key: 'in-use.bin', parts: new Map() });
  await app.evaluate(
    ({ app }, { workspace, connectionId, bucket }) => {
      const taskManager = app.__stordockTestTasks;
      taskManager.records.set('local-phase1', {
        metadata: {
          id: 'local-phase1',
          connectionId,
          bucket,
          status: 'paused',
          direction: 'upload',
        },
        descriptor: { state: { checkpoint: { uploadId: 'native-in-use' } } },
        emit: () => {},
      });
    },
    { workspace: process.cwd(), connectionId: connection.id, bucket: server.bucket },
  );
  const uploads = await page.evaluate(
    (input) => window.ossDesk.feature('bucket:list-uploads', input),
    input,
  );
  assert.equal(uploads.uploads.find((item) => item.uploadId === 'native-in-use').activeLocal, true);
  const abort = await page.evaluate(
    (input) =>
      window.ossDesk.feature('bucket:prepare', {
        ...input,
        kind: 'abort-uploads',
        values: [{ key: 'orphan.bin', uploadId: 'native-orphan' }],
      }),
    input,
  );
  await page.evaluate(
    ({ planId, bucket }) =>
      window.ossDesk.feature('bucket:execute', { planId, confirmation: bucket }),
    { planId: abort.id, bucket: server.bucket },
  );
  assert.equal(server.uploads.has('native-orphan'), false);
  assert.equal(server.uploads.has('native-in-use'), true);
  await app.evaluate(({ app }) => {
    const taskManager = app.__stordockTestTasks;
    taskManager.records.delete('local-phase1');
  }, process.cwd());
  const cli = await page.evaluate(() => window.ossDesk.feature('connections:detect-cli'));
  assert.ok(!JSON.stringify(cli).includes('cli-secret-never-render'));
  await page.evaluate(
    (planId) =>
      window.ossDesk.feature('connections:import-cli', {
        planId,
        indices: [0],
        allowInsecure: true,
      }),
    cli.id,
  );
  const persisted = await fs.readFile(path.join(data, 'connections.json'), 'utf8');
  assert.ok(
    !persisted.includes('cli-secret-never-render') && !persisted.includes('cli-token-never-render'),
  );
  assert.equal((await page.evaluate(() => window.ossDesk.connections())).length, 2);
  assert.deepEqual(errors, []);
  await page.screenshot({ path: 'test-results/phase1-desktop.png', animations: 'disabled' });
  console.log(
    'Phase 1 desktop passed: bucket plan/confirm, CORS, multipart local-task protection and secret-free CLI import. Real Electron security/storage/IPC; S3 uses the local HTTP fixture.',
  );
} catch (error) {
  console.error(error);
  const page = app?.windows()[0];
  if (page)
    await page.screenshot({ path: 'test-results/phase1-desktop-failure.png' }).catch(() => {});
  throw error;
} finally {
  if (app) await app.close();
  await server.close();
  const resolved = path.resolve(data);
  if (path.dirname(resolved) === testRoot && path.basename(resolved).startsWith('phase1-desktop-'))
    await fs.rm(resolved, { recursive: true, force: true });
}
