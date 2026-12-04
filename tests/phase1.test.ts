import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { Readable } from 'node:stream';
import { csvRows, safeLink } from '../src/lib/textViews';
import { s3Presets, presetEndpoint } from '../src/lib/presets';
const require = createRequire(import.meta.url),
  { createS3Fixture } = require('./s3-fixture.cjs'),
  { S3Provider } = require('../electron/s3.cjs'),
  { AliyunProvider } = require('../electron/oss.cjs'),
  { validateConnection } = require('../electron/connection.cjs'),
  { setupFeatures } = require('../electron/features.cjs'),
  buckets = require('../electron/buckets.cjs'),
  media = require('../electron/media.cjs'),
  objects = require('../electron/object-features.cjs'),
  cli = require('../electron/cli-config.cjs'),
  { taskManager } = require('../electron/tasks.cjs'),
  { mapListing } = require('../electron/core.cjs');
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function fixture() {
  const server = await createS3Fixture();
  cleanup.push(() => server.close());
  const connection = validateConnection({
    id: 'phase1',
    name: 'fixture',
    provider: 's3',
    endpoint: server.endpoint,
    region: 'us-east-1',
    accessKeyId: 'fixture-key',
    accessKeySecret: 'fixture-secret',
    allowInsecure: true,
    forcePathStyle: true,
  });
  const provider = new S3Provider();
  return { server, connection, provider };
}
function feature(connection: any, provider: any, extras: Record<string, unknown> = {}) {
  let handler: (action: string, input?: Record<string, unknown>) => Promise<any> = async () => {};
  setupFeatures(
    (_channel: string, invoke: typeof handler) => {
      handler = invoke;
    },
    {
      connectionFor: async (id: string, bucket: string) => {
        if (id !== connection.id) throw new Error('连接不存在');
        if (connection.bucket && connection.bucket !== bucket) throw new Error('仅允许指定 Bucket');
        return { ...connection };
      },
      providerFor: () => provider,
      ...extras,
    },
  );
  return handler;
}
describe('recursive directory and file search', () => {
  it('finds implicit and empty directories, keeps files, pagination and exact keys', () => {
    const page = mapListing(
      {
        objects: [
          { name: 'root/nested/deep/file.txt', size: 1 },
          { name: 'root/nested/empty/', size: 0 },
          { name: 'root/no-match.bin', size: 2 },
        ],
        isTruncated: true,
        nextContinuationToken: 'next',
      },
      'root/',
      'nested',
    );
    expect(page.objects.map((item: any) => [item.key, item.kind])).toEqual([
      ['root/nested/', 'folder'],
      ['root/nested/deep/', 'folder'],
      ['root/nested/empty/', 'folder'],
      ['root/nested/deep/file.txt', 'file'],
    ]);
    expect(page.scanned).toBe(3);
    expect(page.cursor).toBe('next');
  });
  it('searches actual S3 listings without a delimiter and includes inferred directories', async () => {
    const { server, connection, provider } = await fixture();
    server.objects.set('nested/deep/needle.txt', Buffer.from('found'));
    const result = await provider.list(connection, {
      bucket: server.bucket,
      prefix: '',
      query: 'deep',
    });
    expect(result.objects.map((item: any) => item.key)).toEqual([
      'nested/deep/',
      'nested/deep/needle.txt',
    ]);
    expect(
      server.requests.find((request: any) => request.query['list-type'] === '2').query.delimiter,
    ).toBeUndefined();
  });
});
describe('bucket plans through real S3 SDK', () => {
  it('reads info, previews ACL changes, rejects stale plans and requires confirmation for deletion', async () => {
    const { server, connection, provider } = await fixture(),
      invoke = feature(connection, provider),
      input = { connectionId: connection.id, bucket: server.bucket };
    expect((await invoke('bucket:info', input)).region).toBe('us-east-1');
    const plan = await invoke('bucket:prepare', {
      ...input,
      kind: 'acl',
      values: { acl: 'public-read' },
    });
    await buckets.write(provider, connection, server.bucket, 'acl', { acl: 'public-read-write' });
    await expect(invoke('bucket:execute', { planId: plan.id })).rejects.toThrow('已变化');
    const fresh = await invoke('bucket:prepare', {
      ...input,
      kind: 'acl',
      values: { acl: 'private' },
    });
    await invoke('bucket:execute', { planId: fresh.id });
    expect((await invoke('bucket:acl', input)).acl).toBe('private');
    await expect(
      invoke('bucket:prepare', { ...input, kind: 'delete', values: {} }),
    ).rejects.toThrow('非空');
    const create = await invoke('bucket:prepare', {
      connectionId: connection.id,
      bucket: 'phase1-empty',
      kind: 'create',
      values: { acl: 'private' },
    });
    await invoke('bucket:execute', { planId: create.id });
    expect(server.bucketObjects.has('phase1-empty')).toBe(true);
    const remove = await invoke('bucket:prepare', {
      connectionId: connection.id,
      bucket: 'phase1-empty',
      kind: 'delete',
      values: {},
    });
    await expect(
      invoke('bucket:execute', { planId: remove.id, confirmation: 'wrong' }),
    ).rejects.toThrow('完整 Bucket');
    const remove2 = await invoke('bucket:prepare', {
      connectionId: connection.id,
      bucket: 'phase1-empty',
      kind: 'delete',
      values: {},
    });
    server.bucketObjects.get('phase1-empty').set('new.txt', Buffer.from('race'));
    await expect(
      invoke('bucket:execute', { planId: remove2.id, confirmation: 'phase1-empty' }),
    ).rejects.toThrow('非空');
    server.bucketObjects.get('phase1-empty').clear();
    const remove3 = await invoke('bucket:prepare', {
      connectionId: connection.id,
      bucket: 'phase1-empty',
      kind: 'delete',
      values: {},
    });
    await invoke('bucket:execute', { planId: remove3.id, confirmation: 'phase1-empty' });
    expect(server.bucketObjects.has('phase1-empty')).toBe(false);
  });
  it('round-trips CORS and versioning, rejects invalid XML and blocks unplanned writes', async () => {
    const { server, connection, provider } = await fixture(),
      invoke = feature(connection, provider),
      input = { connectionId: connection.id, bucket: server.bucket };
    expect(await invoke('bucket:cors', input)).toEqual([]);
    const values = [
      {
        allowedOrigins: ['https://example.com'],
        allowedMethods: ['GET', 'HEAD'],
        allowedHeaders: ['*'],
        exposeHeaders: ['ETag'],
        maxAgeSeconds: 60,
      },
    ];
    const plan = await invoke('bucket:prepare', { ...input, kind: 'cors', values });
    await invoke('bucket:execute', { planId: plan.id });
    expect(await invoke('bucket:cors', input)).toEqual(values);
    const clear = await invoke('bucket:prepare', { ...input, kind: 'cors', values: [] });
    await invoke('bucket:execute', { planId: clear.id });
    expect(await invoke('bucket:cors', input)).toEqual([]);
    const version = await invoke('bucket:prepare', {
      ...input,
      kind: 'versioning',
      values: { status: 'Enabled' },
    });
    await invoke('bucket:execute', { planId: version.id });
    expect(await invoke('bucket:versioning', input)).toEqual({ status: 'Enabled' });
    expect(await invoke('bucket:lifecycle', input)).toEqual([]);
    await expect(
      invoke('bucket:acl', { ...input, values: { acl: 'public-read' } }),
    ).rejects.toThrow('预览');
    expect(() =>
      buckets.cors([{ ...values[0], allowedOrigins: ['https://example.com/<inject>'] }]),
    ).toThrow();
    expect(() =>
      buckets.validateChange('versioning', { status: 'Disabled' }, connection),
    ).toThrow();
    await expect(invoke('bucket:referer', input)).rejects.toThrow('仅阿里云');
  });
  it('binds plans to connection identity and enforces pinned bucket scope', async () => {
    const { server, connection, provider } = await fixture(),
      invoke = feature(connection, provider);
    const plan = await invoke('bucket:prepare', {
      connectionId: connection.id,
      bucket: server.bucket,
      kind: 'acl',
      values: { acl: 'public-read' },
    });
    connection.region = 'ap-southeast-1';
    await expect(invoke('bucket:execute', { planId: plan.id })).rejects.toThrow('连接目标');
    connection.region = 'us-east-1';
    const stylePlan = await invoke('bucket:prepare', {
      connectionId: connection.id,
      bucket: server.bucket,
      kind: 'acl',
      values: { acl: 'public-read' },
    });
    connection.forcePathStyle = false;
    await expect(invoke('bucket:execute', { planId: stylePlan.id })).rejects.toThrow('连接目标');
    connection.bucket = server.bucket;
    await expect(
      invoke('bucket:prepare', {
        connectionId: connection.id,
        bucket: 'another-bucket',
        kind: 'create',
        values: {},
      }),
    ).rejects.toThrow('仅允许');
  });
  it('pages multipart uploads and protects local resumable tasks before and during cleanup', async () => {
    const { server, connection, provider } = await fixture(),
      invoke = feature(connection, provider),
      input = { connectionId: connection.id, bucket: server.bucket };
    for (let index = 0; index < 205; index++)
      server.uploads.set(`upload-${index.toString().padStart(3, '0')}`, {
        key: `object-${index}.bin`,
        parts: new Map(),
      });
    const first = await invoke('bucket:list-uploads', input);
    expect(first.uploads).toHaveLength(200);
    expect(first.cursor).toBeDefined();
    const next = await invoke('bucket:list-uploads', { ...input, cursor: first.cursor });
    expect(next.uploads).toHaveLength(5);
    await expect(
      invoke('bucket:prepare', {
        ...input,
        kind: 'abort-uploads',
        values: [{ key: 'fake', uploadId: 'fake' }],
      }),
    ).rejects.toThrow('过期');
    const item = first.uploads[0],
      id = 'local-phase1';
    taskManager.records.set(id, {
      metadata: { id, connectionId: connection.id, bucket: server.bucket, status: 'running' },
      descriptor: { type: 'upload', prefix: '', item: { relativePath: item.key }, state: {} },
    });
    const starting = await invoke('bucket:list-uploads', input);
    expect(starting.uploads.find((row: any) => row.uploadId === item.uploadId).activeLocal).toBe(
      true,
    );
    expect(starting.uploads[1].activeLocal).toBe(false);
    await expect(
      invoke('bucket:prepare', { ...input, kind: 'abort-uploads', values: [item] }),
    ).rejects.toThrow('本地任务');
    taskManager.records.delete(id);
    const local = {
      metadata: { id, connectionId: connection.id, bucket: server.bucket, status: 'paused' },
      descriptor: { state: { checkpoint: { uploadId: item.uploadId } } },
    };
    taskManager.records.set(id, local);
    cleanup.push(async () => {
      taskManager.records.delete(id);
    });
    expect(
      (await invoke('bucket:list-uploads', input)).uploads.find(
        (row: any) => row.uploadId === item.uploadId,
      ).activeLocal,
    ).toBe(true);
    await expect(
      invoke('bucket:prepare', { ...input, kind: 'abort-uploads', values: [item] }),
    ).rejects.toThrow('本地任务');
    taskManager.records.delete(id);
    const plan = await invoke('bucket:prepare', {
      ...input,
      kind: 'abort-uploads',
      values: [item],
    });
    taskManager.records.set(id, local);
    const skipped = await invoke('bucket:execute', {
      planId: plan.id,
      confirmation: server.bucket,
    });
    expect(skipped.results[0].error).toContain('本地任务');
    expect(server.uploads.has(item.uploadId)).toBe(true);
    taskManager.records.delete(id);
    const retry = await invoke('bucket:prepare', {
      ...input,
      kind: 'abort-uploads',
      values: [item],
    });
    await invoke('bucket:execute', { planId: retry.id, confirmation: server.bucket });
    expect(server.uploads.has(item.uploadId)).toBe(false);
  });
});
describe('safe object editing and sharing', () => {
  it('saves UTF-8 conditionally, preserves metadata, and rejects stale and racing writes', async () => {
    const { server, connection, provider } = await fixture(),
      invoke = feature(connection, provider),
      input = { connectionId: connection.id, bucket: server.bucket, key: 'hello.json' };
    server.tagSets.set(input.key, { purpose: 'preserve' });
    server.acls.set(`${server.bucket}/${input.key}`, 'public-read');
    const info = await provider.objectInfo(connection, server.bucket, input.key),
      plan = await invoke('object:prepare-text', {
        ...input,
        etag: info.etag,
        content: '{"updated":"中文"}',
      });
    expect(server.objects.get(input.key).toString()).toContain('你好');
    await invoke('object:save-text', { planId: plan.id, confirmation: '保存' });
    expect(server.objects.get(input.key).toString()).toBe('{"updated":"中文"}');
    expect(
      server.requests.find((request: any) => request.method === 'PUT').headers['if-match'],
    ).toBe(info.etag);
    expect((await provider.objectInfo(connection, server.bucket, input.key)).metadata).toEqual(
      info.metadata,
    );
    expect(server.tagSets.get(input.key)).toEqual({ purpose: 'preserve' });
    expect(server.acls.get(`${server.bucket}/${input.key}`)).toBe('public-read');
    await expect(
      objects.saveText(provider, connection, server.bucket, input.key, {
        etag: info.etag,
        content: 'stale',
      }),
    ).rejects.toThrow('已被修改');
    const fresh = await provider.objectInfo(connection, server.bucket, input.key),
      makeClient = provider.s3Client.bind(provider);
    provider.s3Client = (connection: any) => {
      const client = makeClient(connection),
        send = client.send.bind(client);
      client.send = (command: any, options: any) => {
        if (command.constructor.name === 'PutObjectCommand')
          server.objects.set(input.key, Buffer.from('raced'));
        return send(command, options);
      };
      return client;
    };
    await expect(
      objects.saveText(provider, connection, server.bucket, input.key, {
        etag: fresh.etag,
        content: 'must not overwrite',
      }),
    ).rejects.toThrow('已被修改');
    expect(server.objects.get(input.key).toString()).toBe('raced');
  });
  it('previews object ACL and uses ETag plus permission snapshots', async () => {
    const { server, connection, provider } = await fixture(),
      invoke = feature(connection, provider),
      input = { connectionId: connection.id, bucket: server.bucket, key: 'hello.json' };
    const current = await invoke('object:acl', input),
      plan = await invoke('object:prepare-acl', {
        ...input,
        acl: 'public-read',
        etag: current.etag,
      });
    expect((await invoke('object:acl', input)).acl).toBe('private');
    await invoke('object:save-acl', { planId: plan.id, confirmation: '修改权限' });
    expect((await invoke('object:acl', input)).acl).toBe('public-read');
    const stale = await invoke('object:prepare-acl', {
      ...input,
      acl: 'private',
      etag: current.etag,
    });
    server.objects.set(input.key, Buffer.from('changed'));
    await expect(
      invoke('object:save-acl', { planId: stale.id, confirmation: '修改权限' }),
    ).rejects.toThrow('已变化');
  });
  it('signs custom GET downloads and PUT requests that forbid overwriting', async () => {
    const { server, connection, provider } = await fixture();
    const get = await objects.signed(provider, connection, server.bucket, {
        key: 'hello.json',
        expires: 120,
        download: true,
        filename: '导出.json',
      }),
      getUrl = new URL(get.url);
    expect(getUrl.searchParams.get('response-content-disposition')).toContain('attachment;');
    expect(getUrl.searchParams.get('X-Amz-Expires')).toBe('120');
    const put = await objects.signed(provider, connection, server.bucket, {
      key: 'signed-new.txt',
      method: 'PUT',
      expires: 120,
      contentType: 'text/plain',
    });
    expect(new URL(put.url).searchParams.get('X-Amz-SignedHeaders')).toContain('if-none-match');
    expect(put.headers['If-None-Match']).toBe('*');
    expect(
      (await fetch(put.url, { method: 'PUT', headers: put.headers, body: 'first' })).status,
    ).toBe(200);
    expect(
      (await fetch(put.url, { method: 'PUT', headers: put.headers, body: 'second' })).status,
    ).toBe(412);
    expect(server.objects.get('signed-new.txt').toString()).toBe('first');
    await expect(
      objects.signed(provider, connection, server.bucket, { key: 'a', expires: 59 }),
    ).rejects.toThrow('60 秒');
  });
});
describe('bounded media and text previews', () => {
  it('recognizes MIME-only text and reads head/tail without loading the full log', async () => {
    const { server, connection, provider } = await fixture();
    server.objects.set('no-extension', Buffer.from('UTF-8 文本'));
    server.attributes.set('no-extension', { 'content-type': 'text/plain' });
    expect(
      (await provider.preview(connection, server.bucket, { key: 'no-extension' })).content,
    ).toBe('UTF-8 文本');
    const log = Buffer.from('开头\n' + 'x'.repeat(2 * 1024 * 1024) + '\n末尾');
    server.objects.set('big.log', log);
    const preview = await provider.preview(connection, server.bucket, { key: 'big.log' });
    expect(preview.kind).toBe('large-text');
    const tail = await media.range(
      provider,
      connection,
      server.bucket,
      'big.log',
      'tail',
      preview.etag,
    );
    expect(tail.content.endsWith('末尾')).toBe(true);
    expect(tail.range.start).toBe(log.length - 65536);
    const gets = server.requests.filter(
      (request: any) => request.method === 'GET' && request.path.endsWith('big.log'),
    );
    expect(gets).toHaveLength(1);
    expect(gets[0].headers.range).toBe(`bytes=${log.length - 65536}-${log.length - 1}`);
    await expect(
      media.range(provider, connection, server.bucket, 'big.log', 'tail', 'stale'),
    ).rejects.toThrow('已变化');
  });
  it('restricts media tokens, verifies ranges and expires read-only grants', async () => {
    const { server, connection, provider } = await fixture();
    server.objects.set('clip.mp4', Buffer.from('0123456789'));
    const bridge = new media.MediaBridge(
        async () => connection,
        () => provider,
      ),
      grant = await bridge.issue(connection, server.bucket, 'clip.mp4');
    const response = await bridge.handle(
      new Request(grant.url, { headers: { Range: 'bytes=3-7', Origin: 'ossdesk://app' } }),
    );
    expect(response.status).toBe(206);
    expect(response.headers.get('Content-Range')).toBe('bytes 3-7/10');
    expect(await response.text()).toBe('34567');
    expect((await bridge.handle(new Request(grant.url, { method: 'POST' }))).status).toBe(403);
    expect(
      (await bridge.handle(new Request(grant.url, { headers: { Range: 'bytes=0-1,4-5' } }))).status,
    ).toBe(416);
    server.objects.set('clip.mp4', Buffer.from('changed'));
    expect((await bridge.handle(new Request(grant.url))).status).toBe(412);
    bridge.grants.get(new URL(grant.url).pathname.slice(1)).expires = 0;
    expect((await bridge.handle(new Request(grant.url))).status).toBe(403);
    expect((await bridge.handle(new Request('ossdesk-media://preview/unknown'))).status).toBe(403);
  });
  it('limits thumbnail requests including HEAD to four and rejects oversized originals', async () => {
    let active = 0,
      max = 0,
      streams = 0;
    const provider = {
      objectInfo: async () => {
        active++;
        max = Math.max(max, active);
        await new Promise((resolve) => setTimeout(resolve, 3));
        active--;
        return { size: 8, etag: 'same' };
      },
      client: () => ({
        getStream: async () => {
          streams++;
          return { stream: Readable.from([Buffer.alloc(8)]) };
        },
      }),
    };
    const bridge = new media.MediaBridge(
        async () => ({}),
        () => provider,
      ),
      connection = { id: 'thumb', provider: 's3' };
    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        bridge.thumbnail(connection, 'bucket', `image-${index}.png`),
      ),
    );
    expect(max).toBeLessThanOrEqual(4);
    expect(streams).toBe(12);
    await bridge.thumbnail(connection, 'bucket', 'image-0.png');
    expect(streams).toBe(12);
    provider.objectInfo = async () => ({ size: 3 * 1024 * 1024, etag: 'large' });
    await expect(bridge.thumbnail(connection, 'bucket', 'large.png')).rejects.toThrow('2 MB');
  });
  it('maps OSS APIs and preserves explicit headers for create, restore and signing', async () => {
    const calls: any[] = [];
    const provider = new AliyunProvider(() => ({
      putBucket: async (...args: any[]) => calls.push(args),
      getBucketVersioning: async () => ({}),
      signatureUrlV4: async (...args: any[]) => {
        calls.push(args);
        return 'https://signed.example.com';
      },
      getBucketCORS: async () => ({
        rules: [{ allowedOrigin: ['https://example.com'], allowedMethod: ['GET'] }],
      }),
    }));
    const connection = { provider: 'aliyun', region: 'cn-hangzhou' };
    await buckets.write(provider, connection, 'oss-bucket', 'create', {
      acl: 'public-read',
      storageClass: 'Standard',
    });
    expect(calls[0][1].headers).toEqual({ 'x-oss-acl': 'public-read' });
    expect(
      (await buckets.read(provider, connection, 'oss-bucket', 'cors'))[0].allowedMethods,
    ).toEqual(['GET']);
    const signed = await objects.signed(provider, connection, 'oss-bucket', {
      key: 'new.txt',
      expires: 60,
      method: 'PUT',
    });
    expect(signed.headers['x-oss-forbid-overwrite']).toBe('true');
    expect(calls.at(-1)[0]).toBe('PUT');
  });
});
describe('CLI imports and local text views', () => {
  it('merges AWS profiles without executing helper commands or exposing credentials in previews', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'stordock-cli-test-'));
    cleanup.push(async () => {
      if (
        path.dirname(root) !== path.resolve(os.tmpdir()) ||
        !path.basename(root).startsWith('stordock-cli-test-')
      )
        throw new Error('Invalid cleanup');
      await fs.rm(root, { recursive: true, force: true });
    });
    const credentials = path.join(root, 'credentials'),
      config = path.join(root, 'config');
    await fs.writeFile(
      credentials,
      '[default]\naws_access_key_id=test-id\naws_secret_access_key=never-render-this\naws_session_token=never-render-token\n',
    );
    await fs.writeFile(
      config,
      '[profile default]\nregion=ap-southeast-1\ncredential_process=must-not-execute\n',
    );
    const connection = { id: 'unused' },
      invoke = feature(
        connection,
        {},
        {
          dialog: {
            showOpenDialog: async () => ({ canceled: false, filePaths: [credentials, config] }),
          },
          window: () => undefined,
          serialize: (fn: () => unknown) => fn(),
          vault: {
            importMany: async (items: any[]) =>
              items.map((item) => ({ name: item.name, hasSecret: true })),
          },
        },
      );
    const preview = await invoke('connections:detect-cli');
    expect(preview.profiles[0].region).toBe('ap-southeast-1');
    expect(JSON.stringify(preview)).not.toMatch(/never-render|accessKeySecret|stsToken/);
    await fs.appendFile(config, 'endpoint_url=https://new.example.com\n');
    await expect(
      invoke('connections:import-cli', { planId: preview.id, indices: [0] }),
    ).rejects.toThrow('已变化');
    const fresh = await invoke('connections:detect-cli');
    expect(
      (await invoke('connections:import-cli', { planId: fresh.id, indices: [0] })).connections,
    ).toEqual([{ name: 'AWS · default', hasSecret: true }]);
    await fs.appendFile(config, 'endpoint_url=http://127.0.0.1:9000\n');
    const httpPreview = await invoke('connections:detect-cli');
    expect(httpPreview.profiles[0].allowInsecure).toBe(true);
    await expect(
      invoke('connections:import-cli', { planId: httpPreview.id, indices: [0] }),
    ).rejects.toThrow('明确允许');
    const approved = await invoke('connections:detect-cli');
    expect(
      (
        await invoke('connections:import-cli', {
          planId: approved.id,
          indices: [0],
          allowInsecure: true,
        })
      ).connections,
    ).toHaveLength(1);
    const oversized = path.join(root, 'oversized');
    await fs.writeFile(oversized, 'x'.repeat(1024 * 1024 + 1));
    await expect(cli.inspectFiles([oversized])).rejects.toThrow('1 MB');
    expect(() =>
      cli.configurations([{ content: '[role]\ncredential_process=echo secret\n' }]),
    ).toThrow('不执行');
    const oss = cli.configurations([
      {
        content:
          '[Credentials]\nendpoint=oss-cn-hangzhou.aliyuncs.com\naccessKeyID=id\naccessKeySecret=secret\n',
      },
    ])[0];
    expect(oss.provider).toBe('aliyun');
    expect(oss.region).toBe('cn-hangzhou');
  });
  it('parses quoted multiline CSV with a bounded row count and rejects unsafe links', () => {
    expect(csvRows('name,value\r\n"a,b","line1\nline2"\r\n"quote""x",42')).toEqual([
      ['name', 'value'],
      ['a,b', 'line1\nline2'],
      ['quote"x', '42'],
    ]);
    expect(csvRows(Array.from({ length: 1000 }, (_, i) => `row${i},x`).join('\n'))).toHaveLength(
      200,
    );
    expect(() => csvRows('"unclosed')).toThrow();
    for (const url of [
      'javascript:alert(1)',
      'data:text/html,<script>',
      'https://user:secret@example.com',
    ])
      expect(safeLink(url)).toBeUndefined();
    expect(safeLink('https://example.com')).toBe('https://example.com/');
    for (const preset of s3Presets)
      expect(presetEndpoint(preset, preset.region, '01234567890123456789012345678901')).toMatch(
        /^https?:\/\//,
      );
  });
});
