import { _electron as electron, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs/promises';
const executablePath = process.argv[2] || path.resolve('release/win-unpacked/StorDock.exe');
const testRoot = path.resolve('test-results');
await fs.mkdir(testRoot, { recursive: true });
const profile = await fs.mkdtemp(path.join(testRoot, 'package-session-'));
const env = { ...process.env, OSS_DESK_SMOKE: '1' };
delete env.ELECTRON_RUN_AS_NODE;
delete env.OSS_DESK_DEV_URL;
delete env.OSS_DESK_TEST_DATA;
const app = await electron.launch({
  executablePath,
  args: [`--user-data-dir=${profile}`],
  env,
  timeout: 60000,
});
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await expect(page.getByRole('heading', { name: '连接你的云端空间' })).toBeVisible();
  await expect(page.locator('.topbar-new-connection')).toBeVisible();
  const state = await app.evaluate(({ app }) => ({ packaged: app.isPackaged }));
  if (!state.packaged) throw new Error('Expected a packaged application');
  if (!(await page.evaluate(() => !!window.ossDesk)))
    throw new Error('Preload bridge did not initialize');
  const network = await page.evaluate(() => window.ossDesk.feature('settings:network'));
  if (network.error) throw new Error('Packaged network settings failed to initialize');
  await page.evaluate(() =>
    window.ossDesk.feature('settings:network', { mode: 'system', caPath: '', save: true }),
  );
  await page.evaluate(() =>
    window.ossDesk.feature('settings:network', { mode: 'direct', caPath: '', save: true }),
  );
  const profiles = await page.evaluate(() => window.ossDesk.feature('settings:proxy-profiles'));
  if (!Array.isArray(profiles.profiles)) throw new Error('Proxy profiles IPC failed');
  await page.evaluate(() => window.ossDesk.writeClipboardText('stordock-1.0.0'));
  if (
    !(await app.evaluate(
      async ({ clipboard }) => (await clipboard.readText()) === 'stordock-1.0.0',
    ))
  )
    throw new Error('Packaged native clipboard copy failed');
  if (errors.length) throw new Error(`Page errors: ${errors.join('; ')}`);
  console.log(
    'Packaged Windows executable passed: ASAR resources, app protocol, preload bridge, welcome workspace, network/proxy profiles, and native clipboard.',
  );
} finally {
  await app.close();
  if (path.dirname(profile) === testRoot && path.basename(profile).startsWith('package-session-'))
    await fs.rm(profile, { recursive: true, force: true });
}
