import { _electron as electron, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url),
  { createS3Fixture } = require('../tests/s3-fixture.cjs');
const server = await createS3Fixture(),
  root = path.resolve('.desktop-smoke');
await fs.mkdir(root, { recursive: true });
const data = await fs.mkdtemp(path.join(root, 'phase2-desktop-'));
await fs.writeFile(path.join(data, 'upload-fixture.txt'), 'small native upload');
const env = { ...process.env, OSS_DESK_SMOKE: '1', OSS_DESK_TEST_DATA: data };
delete env.ELECTRON_RUN_AS_NODE;
delete env.OSS_DESK_DEV_URL;
let app;
try {
  app = await electron.launch({ args: ['tests/desktop-entry.cjs'], env, timeout: 60000 });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.waitForSelector('.file-list-area');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const connection = await page.evaluate(
    (endpoint) =>
      window.ossDesk.saveConnection({
        name: 'Phase2 S3',
        provider: 's3',
        endpoint,
        region: 'us-east-1',
        bucket: '',
        accessKeyId: 'fixture',
        accessKeySecret: 'fixture',
        allowInsecure: true,
        forcePathStyle: true,
        remember: true,
      }),
    server.endpoint,
  );
  const input = { connectionId: connection.id, bucket: server.bucket };
  await page.evaluate(
    (input) =>
      window.ossDesk.feature('object:new-text', {
        ...input,
        key: 'new.txt',
        content: 'native text',
      }),
    input,
  );
  assert.equal(server.objects.get('new.txt').toString(), 'native text');
  const stats = await page.evaluate(
    (input) =>
      window.ossDesk.feature('object:folder-stats', {
        ...input,
        prefix: 'folder/',
        revision: 0,
        requestId: crypto.randomUUID(),
      }),
    input,
  );
  assert.equal(stats.count, 1);
  assert.ok(stats.size > 0);
  const plan = await page.evaluate(
    (input) =>
      window.ossDesk.feature('object:prepare-batch', {
        ...input,
        objects: [{ key: 'hello.json', kind: 'file' }],
        change: { kind: 'properties', patch: { cacheControl: 'max-age=45' } },
      }),
    input,
  );
  const result = await page.evaluate(
    (plan) =>
      window.ossDesk.feature('object:batch-edit', { planId: plan.id, confirmation: '批量修改' }),
    plan,
  );
  assert.equal(result.completed, 1);
  assert.equal(server.attributes.get('hello.json')['cache-control'], 'max-age=45');
  const uploaded = await page.evaluate(async (input) => {
    const items = await window.ossDesk.pickUpload();
    return window.ossDesk.upload(input.connectionId, input.bucket, '', items, 'reject', {
      storageClass: 'STANDARD_IA',
      cacheControl: 'max-age=55',
      metadata: { phase: 'two' },
      acl: 'private',
    });
  }, input);
  assert.equal(uploaded.completed, 1);
  const put = server.requests.find(
    (request) => request.method === 'PUT' && request.path.endsWith('/upload-fixture.txt'),
  );
  assert.equal(put.headers['x-amz-storage-class'], 'STANDARD_IA');
  assert.equal(put.headers['cache-control'], 'max-age=55');
  assert.equal(put.headers['x-amz-meta-phase'], 'two');
  assert.equal(put.headers['x-amz-acl'], 'private');
  await page.reload();
  await page.locator('.connection-expand').filter({ hasText: 'Phase2 S3' }).click();
  await page
    .locator('.connection-tree')
    .getByRole('button', { name: server.bucket, exact: true })
    .first()
    .click();
  await expect(page.getByRole('button', { name: 'new.txt', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '分屏视图', exact: true }).click();
  const right = page.getByLabel('右侧面板', { exact: true });
  await expect(right.getByRole('button', { name: 'folder', exact: true })).toBeVisible();
  await right.getByRole('button', { name: 'folder', exact: true }).dblclick();
  await expect(page.getByLabel('右侧目录路径', { exact: true })).toHaveValue('folder/');
  await page
    .getByLabel('左侧面板', { exact: true })
    .locator('[data-object-key="new.txt"]')
    .dragTo(page.getByLabel('右侧文件列表', { exact: true }));
  await expect(page.getByLabel('目标目录', { exact: true })).toHaveValue('folder/');
  await page.getByRole('button', { name: '统计操作范围', exact: true }).click();
  await page.getByRole('button', { name: '确认复制', exact: true }).click();
  await expect(right.getByRole('button', { name: 'new.txt', exact: true })).toBeVisible();
  assert.equal(server.objects.get('folder/new.txt').toString(), 'native text');
  assert.deepEqual(errors, []);
  await fs.mkdir('test-results', { recursive: true });
  await page.screenshot({ path: 'test-results/phase2-desktop.png', animations: 'disabled' });
  console.log(
    'Phase 2 desktop passed: actual IPC, bounded folder statistics, conditional new text, queued batch edit, validated upload defaults and split-pane copy confirmation. S3 uses the local HTTP fixture.',
  );
} catch (error) {
  console.error(error);
  const page = app?.windows()[0];
  if (page)
    await page.screenshot({ path: 'test-results/phase2-desktop-failure.png' }).catch(() => {});
  throw error;
} finally {
  if (app) await app.close();
  await server.close();
  const resolved = path.resolve(data);
  if (path.dirname(resolved) === root && path.basename(resolved).startsWith('phase2-desktop-'))
    await fs.rm(resolved, { recursive: true, force: true });
}
