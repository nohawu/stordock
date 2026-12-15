import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import { t, setLocale } from '../src/i18n';
import english from '../src/i18n/en-US.json';
import chinese from '../src/i18n/zh-CN.json';
const require = createRequire(import.meta.url),
  { NetworkSettings, agents, systemProxy } = require('../electron/network.cjs'),
  { SyncProfiles } = require('../electron/sync-profiles.cjs'),
  { prepareSync, executeSync } = require('../electron/sync.cjs'),
  { BatchNotifications } = require('../electron/notifications.cjs'),
  { S3Provider } = require('../electron/s3.cjs'),
  { taskManager } = require('../electron/tasks.cjs'),
  { createS3Fixture } = require('./s3-fixture.cjs'),
  { httpProxy, socksProxy, listen, track } = require('./network-fixture.cjs');
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
  setLocale('zh-CN');
  vi.unstubAllGlobals();
});
async function directory() {
  const base = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(base, 'stordock-p2-'));
  cleanup.push(async () => {
    if (path.dirname(root) !== base || !path.basename(root).startsWith('stordock-p2-'))
      throw new Error('Invalid cleanup');
    await fs.rm(root, { recursive: true, force: true });
  });
  return root;
}
async function fixture() {
  const server = await createS3Fixture();
  cleanup.push(() => server.close());
  return {
    server,
    provider: new S3Provider(),
    connection: {
      id: 'p2',
      name: 'fixture',
      provider: 's3',
      endpoint: server.endpoint,
      region: 'us-east-1',
      accessKeyId: 'key',
      accessKeySecret: 'secret',
      allowInsecure: true,
      forcePathStyle: true,
    },
  };
}
const secure = {
  isAsyncEncryptionAvailable: async () => true,
  getSelectedStorageBackend: () => 'test',
  encryptStringAsync: async (value: string) => Buffer.from(value).reverse(),
  decryptStringAsync: async (value: Buffer) => ({
    result: Buffer.from(value).reverse().toString(),
  }),
};
function get(url: string, secureTransport = false, options: any = {}) {
  return new Promise<string>((resolve, reject) => {
    const req = (secureTransport ? https : http).get(
      url,
      {
        agent: secureTransport ? agents().httpsAgent : agents().httpAgent,
        timeout: 3000,
        ...options,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          res.statusCode === 200
            ? resolve(Buffer.concat(chunks).toString())
            : reject(new Error(`HTTP ${res.statusCode}`)),
        );
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
  });
}
describe('persistent sync profiles and shared concurrency', () => {
  it('requires picker authorization, keeps settings across restart and never stores credentials', async () => {
    const root = await directory(),
      local = await directory(),
      profiles = new SyncProfiles(root),
      connection = { id: 'conn', provider: 's3' },
      input = {
        name: 'Images',
        connectionId: 'conn',
        bucket: 'bucket',
        prefix: 'images/',
        localRoot: local,
        direction: 'upload',
        rules: '*.tmp',
        strategy: 'md5',
        accessKeySecret: 'must-not-persist',
      };
    await expect(profiles.save(input, connection)).rejects.toThrow('授权');
    profiles.grant(local);
    const saved = await profiles.save(input, connection);
    const restored = await new SyncProfiles(root).get(saved.id);
    expect(restored).toMatchObject({ name: 'Images', localRoot: local, strategy: 'md5' });
    expect(await fs.readFile(path.join(root, 'sync-profiles.json'), 'utf8')).not.toContain(
      'must-not-persist',
    );
    await profiles.remove(saved.id);
    expect(await profiles.list()).toEqual([]);
  });
  it('compares single-part MD5 and executes uploads concurrently within the shared task limit', async () => {
    const root = await directory(),
      journal = await directory();
    await taskManager.initialize(
      journal,
      async () => {},
      () => {},
    );
    cleanup.push(() => taskManager.shutdown());
    taskManager.concurrency = 2;
    const { server, provider, connection } = await fixture();
    await fs.writeFile(path.join(root, 'hello.json'), server.objects.get('hello.json'));
    await fs.utimes(path.join(root, 'hello.json'), new Date(), new Date());
    for (let i = 0; i < 6; i++) await fs.writeFile(path.join(root, `new-${i}.txt`), 'new');
    const plan = await prepareSync(
      provider,
      connection,
      server.bucket,
      '',
      root,
      'upload',
      '',
      'md5',
    );
    expect(plan.items.find((row: any) => row.relative === 'hello.json').action).toBe('skip');
    let peak = 0;
    const states = new Map();
    const result = await executeSync(provider, connection, plan, (row: any) => {
      states.set(row.id, row.status);
      peak = Math.max(peak, [...states.values()].filter((state) => state === 'running').length);
    });
    expect(result).toMatchObject({ completed: 6, failed: 0, skipped: 1 });
    expect(peak).toBe(2);
    expect(server.objects.has('folder/nested.txt')).toBe(true);
  });
  it('rechecks local changes after queue wait and cancels not-yet-scheduled sync files', async () => {
    const root = await directory(),
      journal = await directory();
    await taskManager.initialize(
      journal,
      async () => {},
      () => {},
    );
    cleanup.push(() => taskManager.shutdown());
    taskManager.concurrency = 1;
    const { server, provider, connection } = await fixture();
    for (let i = 0; i < 5; i++) await fs.writeFile(path.join(root, `queue-${i}.txt`), 'before');
    const plan = await prepareSync(provider, connection, server.bucket, '', root, 'upload', '');
    let release!: () => void, started!: () => void;
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    const blocker = taskManager.run(
      { name: 'blocker', direction: 'upload', size: 0, bucket: 'x' },
      async () => {
        started();
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      },
      () => {},
    );
    await entered;
    const pending = executeSync(provider, connection, plan, () => {});
    await vi.waitFor(() =>
      expect(
        [...taskManager.records.values()].some(
          (row: any) => row.metadata.name === 'queue-0.txt' && row.metadata.status === 'queued',
        ),
      ).toBe(true),
    );
    await fs.writeFile(path.join(root, 'queue-0.txt'), 'changed during queue');
    release();
    await blocker;
    const result = await pending;
    expect(result.failed).toBe(1);
    expect(server.objects.has('queue-0.txt')).toBe(false);
    const control = { cancelled: false, ids: new Set<string>() };
    const again = await prepareSync(provider, connection, server.bucket, '', root, 'upload', '');
    const cancelled = await executeSync(
      provider,
      connection,
      again,
      (row: any) => {
        if (row.status === 'running') {
          control.cancelled = true;
          void taskManager.cancel(row.id);
        }
      },
      control,
    );
    expect(cancelled.cancelled).toBe(1);
  });
});
describe('encrypted proxy settings and verified TLS', () => {
  it('routes real S3 HTTP requests through authenticated HTTP proxy and redacts credentials', async () => {
    const root = await directory(),
      { server, provider, connection } = await fixture(),
      proxy = await httpProxy('user', 'proxy-secret');
    cleanup.push(proxy.close);
    const settings = new NetworkSettings(root, secure);
    cleanup.push(async () => settings.close());
    await settings.load();
    await settings.save({
      mode: 'custom',
      proxyUrl: proxy.url,
      username: 'user',
      password: 'proxy-secret',
      caPath: '',
    });
    const result = await provider.list(connection, { bucket: server.bucket, prefix: '' });
    for (let index = 0; index < 4; index++)
      await provider.list(connection, { bucket: server.bucket, prefix: '' });
    expect(result.objects.length).toBeGreaterThan(0);
    expect(proxy.requests).toBeGreaterThan(0);
    expect(JSON.stringify(settings.public())).not.toContain('proxy-secret');
    expect(await fs.readFile(path.join(root, 'network-settings.json'), 'utf8')).not.toContain(
      'proxy-secret',
    );
    expect(settings.redact('http://user:proxy-secret@host error proxy-secret')).not.toContain(
      'proxy-secret',
    );
    const restored = new NetworkSettings(root, secure);
    await restored.load();
    await provider.list(connection, { bucket: server.bucket, prefix: '' });
    expect(restored.public().hasPassword).toBe(true);
    await expect(
      restored.save({ mode: 'custom', proxyUrl: 'http://user:pass@localhost:1', caPath: '' }),
    ).rejects.toThrow('独立字段');
  });
  it('uses authenticated SOCKS5 and resolves system proxy routes without silent direct fallback', async () => {
    const root = await directory(),
      proxy = await socksProxy('user', 'secret');
    cleanup.push(proxy.close);
    const server = http.createServer((_req, res) => res.end('socks-ok')),
      close = track(server),
      port = await listen(server);
    cleanup.push(close);
    const settings = new NetworkSettings(root, secure);
    cleanup.push(async () => settings.close());
    await settings.save({
      mode: 'custom',
      proxyUrl: proxy.url,
      username: 'user',
      password: 'secret',
      caPath: '',
    });
    expect(await get(`http://localhost:${port}/`)).toBe('socks-ok');
    expect(proxy.requests).toBe(1);
    expect(systemProxy('PROXY localhost:8080; DIRECT')).toBe('http://localhost:8080');
    expect(() => systemProxy('UNKNOWN proxy')).toThrow();
    const broken = new NetworkSettings(root, secure, async () => {
      throw new Error('system proxy unavailable');
    });
    await broken.save({ mode: 'system', caPath: '' });
    await expect(get(`http://127.0.0.1:${port}/`)).rejects.toThrow('system proxy unavailable');
  });
  it('trusts only an explicitly selected CA and still rejects a hostname mismatch through CONNECT', async () => {
    const root = await directory(),
      certPath = path.resolve('tests/fixtures/network-test-cert.pem'),
      cert = await fs.readFile(certPath),
      key = await fs.readFile('tests/fixtures/network-test-key.pem'),
      server = https.createServer({ cert, key }, (_req, res) => res.end('tls-ok')),
      close = track(server),
      port = await listen(server);
    cleanup.push(close);
    const proxy = await httpProxy();
    cleanup.push(proxy.close);
    const settings = new NetworkSettings(root, secure);
    cleanup.push(async () => settings.close());
    await settings.save({
      mode: 'custom',
      proxyUrl: proxy.url,
      username: 'user',
      password: 'secret',
      caPath: '',
    });
    await expect(get(`https://localhost:${port}/`, true)).rejects.toThrow();
    await expect(settings.save({ mode: 'direct', caPath: certPath })).rejects.toThrow('授权');
    settings.grant(certPath);
    await settings.save({
      mode: 'custom',
      proxyUrl: proxy.url,
      username: 'user',
      password: 'secret',
      caPath: certPath,
    });
    expect(await get(`https://localhost:${port}/`, true)).toBe('tls-ok');
    const secureProxy = await httpProxy('user', 'secret', { cert, key });
    cleanup.push(secureProxy.close);
    await settings.save({
      mode: 'custom',
      proxyUrl: secureProxy.url,
      username: 'user',
      password: 'secret',
      caPath: certPath,
    });
    expect(await get(`https://localhost:${port}/`, true)).toBe('tls-ok');
    await settings.save({ mode: 'direct', caPath: certPath });
    await expect(
      get(`https://wrong.invalid:${port}/`, true, {
        lookup: (_host: any, _opts: any, callback: any) =>
          callback(null, [{ address: '127.0.0.1', family: 4 }]),
      }),
    ).rejects.toThrow(/Hostname|altnames|IP/);
  });
  it('rejects malformed CA files and keeps the previous configuration when saving fails', async () => {
    const root = await directory(),
      file = path.join(root, 'bad.pem');
    await fs.writeFile(file, '-----BEGIN PRIVATE KEY-----\nsecret');
    const settings = new NetworkSettings(root, secure);
    cleanup.push(async () => settings.close());
    await settings.save({ mode: 'direct', caPath: '' });
    settings.grant(file);
    await expect(settings.save({ mode: 'direct', caPath: file })).rejects.toThrow('私钥');
    expect(settings.public().caPath).toBe('');
    settings.block();
    await expect(get('http://127.0.0.1:1/')).rejects.toThrow('网络配置无法加载');
    await expect(get('https://127.0.0.1:1/', true)).rejects.toThrow('网络配置无法加载');
  });
});
describe('batch notifications and localization', () => {
  it('notifies only in background, respects preferences and never includes filenames or secrets', async () => {
    const root = await directory(),
      shown: any[] = [];
    let focused = true;
    const service = new BatchNotifications(root, {
      supported: () => true,
      focused: () => focused,
      show: (value: any) => shown.push(value),
    });
    await service.load();
    await service.run('upload', async (report: any) =>
      report({ id: '1', status: 'completed', name: 'private-secret-file' }),
    );
    expect(shown).toHaveLength(0);
    focused = false;
    await service.save({ locale: 'en-US' });
    await service.run('sync', async (report: any) => {
      report({ id: '1', status: 'completed', name: 'private-secret-file' });
      report({ id: '2', status: 'failed' });
    });
    expect(shown[0].title).toContain('needs attention');
    expect(JSON.stringify(shown)).not.toContain('private-secret-file');
    await service.save({ notifications: false });
    await service
      .run('sync', async () => {
        throw new Error('secret');
      })
      .catch(() => {});
    expect(shown).toHaveLength(1);
    expect((await new BatchNotifications(root).load()).notifications).toBe(false);
  });
  it('keeps catalogs aligned and interpolates user data without translating or evaluating it', () => {
    expect(Object.keys(english).sort()).toEqual(Object.keys(chinese).sort());
    setLocale('en-US');
    expect(t('分屏视图')).toBe('Split view');
    expect(t('选择 {0}', ['保存'])).toBe('Select 保存');
    expect(t('选择 {0}', ['{1}<script>'])).toBe('Select {1}<script>');
    expect(t('同步中…')).toBe('Syncing…');
    setLocale('zh-CN');
    expect(t('选择 {0}', ['保存'])).toBe('选择 保存');
  });
});
