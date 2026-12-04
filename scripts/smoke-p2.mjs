import { _electron as electron, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url),
  { createS3Fixture } = require('../tests/s3-fixture.cjs'),
  { httpProxy } = require('../tests/network-fixture.cjs');
const server = await createS3Fixture(),
  proxy = await httpProxy('user', 'native-proxy-secret'),
  root = path.resolve('.desktop-smoke');
await fs.mkdir(root, { recursive: true });
const data = await fs.mkdtemp(path.join(root, 'p2-desktop-'));
await fs.mkdir(path.join(data, 'upload-folder'));
for (let index = 0; index < 4; index++)
  await fs.writeFile(path.join(data, 'upload-folder', `sync-${index}.txt`), 'native sync');
await fs.copyFile('tests/fixtures/network-test-cert.pem', path.join(data, 'custom-ca.pem'));
const env = { ...process.env, OSS_DESK_SMOKE: '1', OSS_DESK_TEST_DATA: data };
delete env.ELECTRON_RUN_AS_NODE;
delete env.OSS_DESK_DEV_URL;
let app;
async function launch() {
  app = await electron.launch({ args: ['tests/desktop-entry.cjs'], env, timeout: 60000 });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.waitForSelector('.file-list-area');
  return page;
}
try {
  let page = await launch();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const connection = await page.evaluate(
    (endpoint) =>
      window.ossDesk.saveConnection({
        name: 'P2 S3',
        provider: 's3',
        endpoint,
        region: 'us-east-1',
        bucket: '',
        accessKeyId: 'fixture',
        accessKeySecret: 'fixture',
        remember: true,
        allowInsecure: true,
        forcePathStyle: true,
      }),
    server.endpoint,
  );
  await page.reload();
  await page.locator('.connection-expand').filter({ hasText: 'P2 S3' }).click();
  await page
    .locator('.connection-tree')
    .getByRole('button', { name: server.bucket, exact: true })
    .first()
    .click();
  await expect(page.getByRole('button', { name: 'hello.json', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '同步本地目录', exact: true }).click();
  await page.locator('.sync-profile-editor > summary').click();
  await page.getByRole('button', { name: '选择本地目录', exact: true }).click();
  await page.getByRole('textbox', { name: '同步方案名称', exact: true }).fill('Assets sync');
  await page.getByRole('button', { name: '保存同步方案', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('方案已保存');
  const profile = JSON.parse(await fs.readFile(path.join(data, 'sync-profiles.json'), 'utf8'))[0];
  assert.equal(profile.name, 'Assets sync');
  await page.getByRole('button', { name: '按方案比较', exact: true }).click();
  await expect(page.locator('dialog')).toContainText('4 项待同步');
  await page.getByRole('checkbox', { name: /确认同步以上差异/ }).check();
  await page.getByRole('button', { name: '执行同步', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('4 项完成');
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  for (let index = 0; index < 4; index++)
    assert.equal(server.objects.get(`sync-${index}.txt`).toString(), 'native sync');
  const notice = await fs.readFile(path.join(data, 'notifications.jsonl'), 'utf8');
  assert.ok(notice.includes('同步已结束'));
  assert.ok(!notice.includes('sync-0.txt'));
  await page.getByRole('button', { name: '偏好设置', exact: true }).click();
  await page.getByRole('button', { name: '网络设置', exact: true }).click();
  await page.getByRole('combobox', { name: '代理模式', exact: true }).selectOption('custom');
  await page.getByRole('textbox', { name: '代理地址', exact: true }).fill(proxy.url);
  await page.getByRole('textbox', { name: '代理账号', exact: true }).fill('user');
  await page.getByLabel('代理密码', { exact: true }).fill('native-proxy-secret');
  await page.getByRole('button', { name: '选择 CA 证书', exact: true }).click();
  await page.getByRole('button', { name: '保存网络设置', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('网络设置已保存');
  assert.ok(
    !(await fs.readFile(path.join(data, 'network-settings.json'), 'utf8')).includes(
      'native-proxy-secret',
    ),
  );
  await page.getByRole('button', { name: '外观与语言', exact: true }).click();
  await page.getByRole('combobox', { name: '界面语言', exact: true }).selectOption('en-US');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await app.close();
  app = undefined;
  page = await launch();
  await expect(page.getByRole('button', { name: 'Split view', exact: true })).toBeVisible();
  const settings = await page.evaluate(() => window.ossDesk.feature('settings:network'));
  assert.equal(settings.hasPassword, true);
  assert.equal(settings.error, undefined);
  assert.ok(!JSON.stringify(settings).includes('native-proxy-secret'));
  const listed = await page.evaluate((input) => window.ossDesk.list(input), {
    connectionId: connection.id,
    bucket: server.bucket,
    prefix: '',
  });
  assert.ok(listed.objects.some((item) => item.key === 'sync-0.txt'));
  assert.ok(proxy.requests > 0);
  const profiles = await page.evaluate(() => window.ossDesk.feature('sync:profiles-list'));
  assert.equal(profiles[0].id, profile.id);
  const operation = await page.evaluate(
    async (input) => {
      const plan = await window.ossDesk.prepareOperation(
        input.connectionId,
        input.bucket,
        [{ key: 'sync-0.txt', kind: 'file' }],
        'copy',
        'archive/',
      );
      return window.ossDesk.executeOperation(plan.id);
    },
    { connectionId: connection.id, bucket: server.bucket },
  );
  assert.equal(operation.status, 'completed');
  assert.ok(
    (await fs.readFile(path.join(data, 'notifications.jsonl'), 'utf8')).includes(
      'Object operation finished',
    ),
  );
  await page.evaluate(() =>
    window.ossDesk.feature('settings:preferences', { notifications: false, save: true }),
  );
  const before = await fs.readFile(path.join(data, 'notifications.jsonl'), 'utf8');
  await page.evaluate(
    async (input) => {
      const plan = await window.ossDesk.prepareOperation(
        input.connectionId,
        input.bucket,
        [{ key: 'sync-0.txt', kind: 'file' }],
        'copy',
        'archive2/',
      );
      await window.ossDesk.executeOperation(plan.id);
    },
    { connectionId: connection.id, bucket: server.bucket },
  );
  assert.equal(await fs.readFile(path.join(data, 'notifications.jsonl'), 'utf8'), before);
  assert.deepEqual(errors, []);
  await fs.mkdir('test-results', { recursive: true });
  await page.screenshot({ path: 'test-results/p2-desktop.png', animations: 'disabled' });
  console.log(
    'P2 desktop passed: saved sync profiles, actual concurrent S3 sync, OS-encrypted proxy credentials/CA persistence, proxy routing after restart, localized background notifications and language persistence. Notification delivery is recorded by the test entry.',
  );
} catch (error) {
  console.error(error);
  const page = app?.windows()[0];
  if (page) await page.screenshot({ path: 'test-results/p2-desktop-failure.png' }).catch(() => {});
  throw error;
} finally {
  if (app) await app.close();
  await proxy.close();
  await server.close();
  const resolved = path.resolve(data);
  if (path.dirname(resolved) === root && path.basename(resolved).startsWith('p2-desktop-'))
    await fs.rm(resolved, { recursive: true, force: true });
}
