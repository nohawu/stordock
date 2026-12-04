import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  readWorkspace,
  saveWorkspace,
  duplicateTab,
  tabLabel,
  type WorkspaceTab,
} from '../src/lib/workspace';
import { matchesFilters, validFilters } from '../src/lib/filters';
import type { StorageObject } from '../src/types';
const require = createRequire(import.meta.url),
  { createS3Fixture } = require('./s3-fixture.cjs'),
  { S3Provider } = require('../electron/s3.cjs'),
  management = require('../electron/object-management.cjs'),
  { taskManager } = require('../electron/tasks.cjs'),
  { setupFeatures } = require('../electron/features.cjs');
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
  vi.unstubAllGlobals();
});
const fallback: WorkspaceTab = {
  id: randomUUID(),
  connectionId: 'test',
  bucket: 'bucket',
  region: 'r',
  prefix: '',
  query: '',
  searchMode: 'loaded',
  searchQuery: '',
  filter: 'all',
  sort: { field: 'name', ascending: true },
  selection: [],
  anchor: '',
  scrollTop: 0,
  history: [''],
  position: 0,
};
function memory() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) || null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  return values;
}
async function fixture() {
  const server = await createS3Fixture();
  cleanup.push(() => server.close());
  const connection = {
      id: 'phase2',
      name: 'fixture',
      provider: 's3',
      endpoint: server.endpoint,
      region: 'us-east-1',
      accessKeyId: 'key',
      accessKeySecret: 'secret',
      allowInsecure: true,
      forcePathStyle: true,
    },
    provider = new S3Provider();
  return { server, connection, provider };
}
async function tasks() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'stordock-phase2-'));
  await taskManager.initialize(
    root,
    async () => {},
    () => {},
  );
  cleanup.push(async () => {
    await taskManager.shutdown();
    await fs.rm(root, { recursive: true, force: true });
  });
}
describe('independent workspace v2', () => {
  it('migrates v1 active paths and bookmarks, retains duplicate bucket tabs across v2 reloads', () => {
    const values = memory();
    values.set(
      'stordock-workspace-v1',
      JSON.stringify({
        tabs: [{ ...fallback, id: 'test/bucket', prefix: 'logs/' }],
        activeId: 'test/bucket',
        bookmarks: [
          { connectionId: 'test', bucket: 'bucket', region: 'r', prefix: 'logs/', name: 'logs' },
        ],
      }),
    );
    const restored = readWorkspace(fallback);
    expect(restored.tabs[0].id).toMatch(/^[\da-f-]{36}$/);
    expect(restored.activeId).toBe(restored.tabs[0].id);
    expect(restored.bookmarks).toHaveLength(1);
    const second = duplicateTab(restored.tabs[0]);
    second.prefix = 'images/';
    expect(second.id).not.toBe(restored.activeId);
    expect(tabLabel(second)).toBe('bucket / images');
    saveWorkspace(
      [...restored.tabs, second],
      restored.activeId,
      restored.bookmarks,
      second.id,
      true,
    );
    const next = readWorkspace(fallback);
    expect(next.tabs).toHaveLength(2);
    expect(next.rightId).toBe(second.id);
    expect(next.split).toBe(true);
    expect(next.tabs[0].prefix).toBe('logs/');
  });
  it('sanitizes persisted filters and rejects invalid sizes without hiding normal folders', () => {
    const object = {
      key: 'nested/file.LOG',
      kind: 'file',
      size: 15,
      lastModified: '2026-12-01T00:00:00Z',
      storageClass: 'Standard',
    } as StorageObject;
    expect(
      matchesFilters(object, {
        minSize: 10,
        maxSize: 20,
        extensions: '.log, .gz',
        after: '2026-11-30',
        storageClass: 'STANDARD',
      }),
    ).toBe(true);
    for (const filters of [
      { minSize: 20 },
      { maxSize: 10 },
      { before: '2026-11-30' },
      { extensions: '.jpg' },
      { storageClass: 'IA' },
    ])
      expect(matchesFilters(object, filters)).toBe(false);
    expect(matchesFilters({ ...object, kind: 'folder' }, {})).toBe(true);
    expect(matchesFilters({ ...object, kind: 'folder' }, { minSize: 0 })).toBe(false);
    expect(validFilters({ minSize: -1, maxSize: Infinity, after: 'bad', extensions: 7 })).toEqual(
      {},
    );
  });
});
describe('object management against S3 HTTP', () => {
  it('uses a single delimited request for case-sensitive prefix matching', async () => {
    const { server, connection, provider } = await fixture();
    server.objects.set('folder/sibling.log', Buffer.from('1'));
    server.objects.set('folder/sub/file.txt', Buffer.from('2'));
    const result = await provider.list(connection, {
      bucket: server.bucket,
      prefix: 'folder/',
      query: 's',
      matchMode: 'prefix',
    });
    expect(result.objects.map((item: any) => item.key)).toEqual(
      expect.arrayContaining(['folder/sibling.log', 'folder/sub/']),
    );
    const requests = server.requests.filter((item: any) => item.query['list-type'] === '2');
    expect(requests).toHaveLength(1);
    expect(requests[0].query.delimiter).toBe('/');
  });
  it('creates UTF-8 text using server-side no-overwrite and validates upload defaults', async () => {
    const { server, connection, provider } = await fixture();
    await management.createText(provider, connection, server.bucket, 'new.txt', '中文');
    expect(server.objects.get('new.txt').toString()).toBe('中文');
    await expect(
      management.createText(provider, connection, server.bucket, 'new.txt', 'replace'),
    ).rejects.toThrow();
    expect(server.objects.get('new.txt').toString()).toBe('中文');
    expect(
      management.validateDefaults(
        {
          storageClass: 'STANDARD_IA',
          metadata: { env: 'test' },
          cacheControl: 'max-age=60',
          acl: 'private',
        },
        's3',
      ),
    ).toMatchObject({ storageClass: 'STANDARD_IA' });
    for (const input of [
      { storageClass: 'bad' },
      { cacheControl: 'a\r\nInjected: true' },
      { metadata: { bad: '中文' } },
      { acl: 'unknown' },
    ])
      expect(() => management.validateDefaults(input, 's3')).toThrow();
    expect(() =>
      management.validateBatch({ kind: 'tags', values: { a: 'x'.repeat(257) } }, 's3'),
    ).toThrow();
  });
  it('recursively snapshots batches, merges metadata, preserves public ACL/tags, and rejects stale files', async () => {
    await tasks();
    const { server, connection, provider } = await fixture();
    server.tagSets.set('hello.json', { keep: 'tag' });
    server.acls.set(`${server.bucket}/hello.json`, 'public-read');
    const plan = await management.prepareBatch(
      provider,
      connection,
      server.bucket,
      [{ key: 'hello.json', kind: 'file' }],
      {
        kind: 'properties',
        mode: 'merge',
        patch: { metadata: { new: 'value' }, cacheControl: 'max-age=30' },
      },
    );
    const result = await management.executeBatch(
      provider,
      connection,
      server.bucket,
      plan,
      () => {},
    );
    expect(result.completed).toBe(1);
    const info = await provider.objectInfo(connection, server.bucket, 'hello.json');
    expect(info.metadata).toMatchObject({ new: 'value', project: 'fixture-project' });
    expect(info.cacheControl).toBe('max-age=30');
    expect(server.tagSets.get('hello.json')).toEqual({ keep: 'tag' });
    expect(server.acls.get(`${server.bucket}/hello.json`)).toBe('public-read');
    const stale = await management.prepareBatch(
      provider,
      connection,
      server.bucket,
      [{ key: 'folder/', kind: 'folder' }],
      { kind: 'storage', storageClass: 'STANDARD_IA' },
    );
    expect(stale.count).toBeGreaterThan(0);
    const key = stale.entries[0].key;
    server.objects.set(key, Buffer.from('changed'));
    const stopped = await management.executeBatch(
      provider,
      connection,
      server.bucket,
      stale,
      () => {},
    );
    expect(stopped.failed).toBeGreaterThan(0);
    expect(server.objects.get(key).toString()).toBe('changed');
  });
  it('enforces shared task concurrency, cancels remaining work, and retries only the failed task', async () => {
    await tasks();
    const { server, connection, provider } = await fixture();
    server.objects.set('retry.txt', Buffer.from('ok'));
    server.objects.set('good.txt', Buffer.from('ok'));
    server.controls.failCopyKey = 'retry.txt';
    const plan = await management.prepareBatch(
      provider,
      connection,
      server.bucket,
      [
        { key: 'retry.txt', kind: 'file' },
        { key: 'good.txt', kind: 'file' },
      ],
      { kind: 'properties', patch: { cacheControl: 'max-age=90' } },
    );
    const result = await management.executeBatch(
      provider,
      connection,
      server.bucket,
      plan,
      () => {},
    );
    expect(result).toMatchObject({ completed: 1, failed: 1 });
    const failed = [...taskManager.records.values()].find(
      (row: any) => row.metadata.name === 'retry.txt',
    );
    const count = server.requests.filter(
      (row: any) => row.method === 'PUT' && row.path.endsWith('/good.txt'),
    ).length;
    server.controls.failCopyKey = undefined;
    expect((await taskManager.retry(failed.metadata.id)).status).toBe('completed');
    expect(
      server.requests.filter((row: any) => row.method === 'PUT' && row.path.endsWith('/good.txt')),
    ).toHaveLength(count);
    expect(
      await management.executeBatch(provider, connection, server.bucket, plan, () => {}, {
        cancelled: true,
        ids: new Set(),
      }),
    ).toMatchObject({ completed: 0, remaining: 2 });
  });
  it('binds batch plans to the connection target before writing', async () => {
    const { server, connection, provider } = await fixture();
    let invoke: any;
    setupFeatures(
      (_channel: string, handler: any) => {
        invoke = handler;
      },
      {
        connectionFor: async () => ({ ...connection }),
        providerFor: () => provider,
        emit: () => {},
      },
    );
    const plan = await invoke('object:prepare-batch', {
      connectionId: connection.id,
      bucket: server.bucket,
      objects: [{ key: 'hello.json', kind: 'file' }],
      change: { kind: 'storage', storageClass: 'STANDARD_IA' },
    });
    connection.forcePathStyle = false;
    await expect(
      invoke('object:batch-edit', { planId: plan.id, confirmation: '批量修改' }),
    ).rejects.toThrow('目标已变化');
  });
});
describe('shared queue and provider mappings', () => {
  it('retains edit task history across restart without claiming that in-memory retries can resume', async () => {
    const { TransferManager } = require('../electron/tasks.cjs'),
      root = await fs.mkdtemp(path.join(os.tmpdir(), 'stordock-edit-history-'));
    cleanup.push(() => fs.rm(root, { recursive: true, force: true }));
    const first = new TransferManager();
    await first.initialize(
      root,
      async () => {},
      () => {},
    );
    await first.run(
      { name: 'edited.txt', direction: 'edit', size: 1, bucket: 'bucket' },
      async () => {},
      () => {},
    );
    await first.shutdown();
    const second = new TransferManager();
    await second.initialize(
      root,
      async () => {},
      () => {},
    );
    expect(second.list()).toEqual([
      expect.objectContaining({
        name: 'edited.txt',
        direction: 'edit',
        status: 'completed',
        canRetry: false,
      }),
    ]);
    await second.shutdown();
  });
  it('never exceeds the global queue limit and cancels before starting the remaining files', async () => {
    await tasks();
    taskManager.concurrency = 2;
    const { server, connection, provider } = await fixture();
    const roots = Array.from({ length: 8 }, (_, index) => {
      const key = `queue-${index}.txt`;
      server.objects.set(key, Buffer.from('x'));
      return { key, kind: 'file' };
    });
    const plan = await management.prepareBatch(provider, connection, server.bucket, roots, {
        kind: 'tags',
        mode: 'replace',
        values: { phase: 'two' },
      }),
      states = new Map<string, string>();
    let peak = 0;
    const first = await management.executeBatch(
      provider,
      connection,
      server.bucket,
      plan,
      (value: any) => {
        states.set(value.id, value.status);
        peak = Math.max(peak, [...states.values()].filter((status) => status === 'running').length);
      },
    );
    expect(first.completed).toBe(8);
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(2);
    taskManager.concurrency = 1;
    const control = { cancelled: false, ids: new Set<string>() };
    const cancelled = await management.executeBatch(
      provider,
      connection,
      server.bucket,
      plan,
      (value: any) => {
        if (value.status === 'running') {
          control.cancelled = true;
          void taskManager.cancel(value.id);
        }
      },
      control,
    );
    expect(cancelled).toMatchObject({ cancelled: 1, remaining: 7 });
  });
  it('forwards upload defaults to both small PUT and multipart initiation', async () => {
    await tasks();
    const { server, connection, provider } = await fixture(),
      root = await fs.mkdtemp(path.join(os.tmpdir(), 'stordock-upload-'));
    cleanup.push(() => fs.rm(root, { recursive: true, force: true }));
    const filePath = path.join(root, 'large.txt');
    await fs.writeFile(filePath, Buffer.alloc(1100000, 65));
    const defaults = management.validateDefaults(
      {
        storageClass: 'STANDARD_IA',
        cacheControl: 'max-age=60',
        metadata: { project: 'two' },
        acl: 'private',
      },
      's3',
    );
    const result = await provider.upload(
      connection,
      server.bucket,
      '',
      [{ path: filePath, defaults }],
      () => {},
    );
    expect(result.completed).toBe(1);
    const initiated = server.requests.find(
      (row: any) => row.method === 'POST' && Object.hasOwn(row.query, 'uploads'),
    );
    expect(initiated.headers).toMatchObject({
      'x-amz-storage-class': 'STANDARD_IA',
      'cache-control': 'max-age=60',
      'x-amz-meta-project': 'two',
      'x-amz-acl': 'private',
    });
  });
  it('keeps OSS ACL and unchanged HTTP metadata during property rewrites', async () => {
    let copied: any;
    const info = {
        size: 1,
        etag: 'etag',
        storageClass: 'Standard',
        metadata: { keep: 'yes' },
        contentType: 'text/plain',
        cacheControl: 'max-age=60',
      },
      provider = {
        objectInfo: async () => info,
        client: () => ({
          getACL: async () => ({ acl: 'public-read' }),
          copy: async (...args: any[]) => {
            copied = args;
          },
        }),
      };
    await require('../electron/advanced.cjs').editProperties(
      provider,
      { provider: 'aliyun' },
      'bucket',
      'file.txt',
      { ...info, cacheControl: 'max-age=90' },
    );
    expect(copied[3]).toMatchObject({
      meta: { keep: 'yes' },
      headers: {
        'x-oss-object-acl': 'public-read',
        'Content-Type': 'text/plain',
        'Cache-Control': 'max-age=90',
        'x-oss-copy-source-if-match': 'etag',
      },
    });
  });
});
describe('bounded cancellable folder statistics', () => {
  it('streams progress, caches by revision, and cancels before accepting an in-flight page', async () => {
    const stats = new management.FolderStatistics(),
      connection = { id: 'a', provider: 's3', endpoint: 'https://example.test' },
      progress: any[] = [];
    let calls = 0,
      release: any;
    const provider = {
      client: () => ({
        listV2: async (query: any) => {
          calls++;
          if (query['continuation-token']) return { objects: [{ name: 'logs/b', size: 5 }] };
          return {
            objects: [{ name: 'logs/a', size: 3 }],
            isTruncated: true,
            nextContinuationToken: 'next',
          };
        },
      }),
    };
    const result = await stats.scan(
      provider,
      connection,
      'bucket',
      'logs/',
      0,
      randomUUID(),
      (value: any) => progress.push(value),
    );
    expect(result).toMatchObject({ count: 2, size: 8 });
    expect(progress).toHaveLength(2);
    expect(
      (await stats.scan(provider, connection, 'bucket', 'logs/', 0, randomUUID())).cached,
    ).toBe(true);
    expect(calls).toBe(2);
    await stats.scan(provider, connection, 'bucket', 'logs/', 1, randomUUID());
    expect(calls).toBe(4);
    const id = randomUUID(),
      pending = stats.scan(
        {
          client: () => ({
            listV2: () =>
              new Promise((resolve) => {
                release = resolve;
              }),
          }),
        },
        connection,
        'bucket',
        'other/',
        0,
        id,
      );
    stats.cancel(id);
    release({ objects: [{ name: 'other/a', size: 99 }] });
    await expect(pending).rejects.toThrow();
    expect(stats.jobs.size).toBe(0);
  });
  it('rejects objects outside the requested prefix and repeated cursors', async () => {
    const stats = new management.FolderStatistics(),
      connection = { id: 'a', provider: 's3' };
    await expect(
      stats.scan(
        { client: () => ({ listV2: async () => ({ objects: [{ name: 'outside', size: 1 }] }) }) },
        connection,
        'bucket',
        'logs/',
        0,
        randomUUID(),
      ),
    ).rejects.toThrow('目录外');
    await expect(
      stats.scan(
        {
          client: () => ({
            listV2: async () => ({
              objects: [],
              isTruncated: true,
              nextContinuationToken: 'repeat',
            }),
          }),
        },
        connection,
        'bucket',
        'logs/',
        0,
        randomUUID(),
      ),
    ).rejects.toThrow('分页');
  });
});
