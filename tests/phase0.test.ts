import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { objectType, storageClassLabel } from '../src/lib/objects';
import { objectAddress, markdownLink, htmlImage } from '../src/lib/addresses';
import { keyValueErrors, parseKeyValues } from '../src/lib/keyValues';
import { fitLayout } from '../src/lib/layout';
import type { StorageObject } from '../src/types';
const require = createRequire(import.meta.url);
const { validateConnection } = require('../electron/connection.cjs');
const { ClipboardUploads } = require('../electron/clipboard-uploads.cjs');
const { TransferManager } = require('../electron/tasks.cjs');
const { setupFeatures } = require('../electron/features.cjs');
const archives = require('../electron/archives.cjs');
const connection = {
  name: '生产',
  provider: 's3',
  endpoint: 'https://s3.example.com',
  accessKeyId: 'key',
  accessKeySecret: 'secret',
  color: 'red',
  customDomain: 'https://cdn.example.com/base/',
  bucketDomains: { 'media.bucket': 'https://media.example.com/assets/' },
};

describe('Phase 0 object information and validation', () => {
  it.each([
    ['exe', 'other'],
    ['dmg', 'other'],
    ['bin', 'other'],
    ['mp3', 'audio'],
    ['pdf', 'pdf'],
    ['txt', 'text'],
    ['md', 'text'],
    ['tsx', 'code'],
    ['webp', 'image'],
    ['zip', 'archive'],
    ['mp4', 'video'],
  ])('classifies %s as %s', (ext, kind) => {
    expect(objectType({ kind: 'file', name: `file.${ext.toUpperCase()}` } as StorageObject)).toBe(
      kind,
    );
  });
  it('labels both provider storage classes with a safe fallback', () => {
    for (const value of [
      'Standard',
      'IA',
      'Archive',
      'ColdArchive',
      'DeepColdArchive',
      'STANDARD',
      'STANDARD_IA',
      'ONEZONE_IA',
      'INTELLIGENT_TIERING',
      'GLACIER',
      'GLACIER_IR',
      'DEEP_ARCHIVE',
    ])
      expect(storageClassLabel(value)).not.toBe(value);
    expect(storageClassLabel('future-class')).toBe('future-class');
  });
  it('rejects duplicate metadata, invalid ASCII, excessive bytes and tags', () => {
    expect(
      keyValueErrors(
        [
          { key: 'Project', value: 'a' },
          { key: 'project', value: 'b' },
        ],
        'metadata',
      ).errors,
    ).toEqual(['键名重复', '键名重复']);
    for (const value of [
      '[]',
      'null',
      '{"a":1}',
      '{"bad key":"a"}',
      '{"a":"中文"}',
      '{"a":"line\\nbreak"}',
    ])
      expect(() => parseKeyValues(value, 'metadata')).toThrow();
    expect(() =>
      parseKeyValues(
        JSON.stringify(
          Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`key${i}`, 'x'.repeat(2048)])),
        ),
        'metadata',
      ),
    ).toThrow('8 KB');
    expect(() =>
      parseKeyValues(
        JSON.stringify(
          Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`key${i}`, 'value'])),
        ),
        'tags',
      ),
    ).toThrow('10');
    expect(parseKeyValues('{"环境":"生产"}', 'tags')).toEqual({ 环境: '生产' });
    expect(parseKeyValues('{"env":"a","ENV":"b"}', 'tags')).toEqual({ env: 'a', ENV: 'b' });
  });
  it('validates domain metadata, preserves imports, and encodes paths once', () => {
    const saved = validateConnection(connection);
    const address = objectAddress(saved, 'media.bucket', '目录//a%2Fb #?.png');
    expect(address.customUrl).toBe(
      'https://media.example.com/assets/%E7%9B%AE%E5%BD%95//a%252Fb%20%23%3F.png',
    );
    expect(objectAddress(saved, 'other-bucket', 'a.png').customUrl).toBe(
      'https://cdn.example.com/base/a.png',
    );
    const imported = archives.inspect({
      format: 'stordock-connections',
      version: 1,
      connections: [archives.configuration(saved)],
    }).connections[0];
    expect(imported).toMatchObject({
      color: 'red',
      customDomain: 'https://cdn.example.com/base',
      bucketDomains: { 'media.bucket': 'https://media.example.com/assets' },
    });
    for (const customDomain of [
      'javascript:alert(1)',
      'http://cdn.example.com',
      'https://user:password@cdn.example.com',
      'https://cdn.example.com/?secret=value',
      'https://cdn.example.com/#fragment',
      'https://cdn.example.com/\ninjected',
    ])
      expect(() => validateConnection({ ...connection, customDomain })).toThrow();
    expect(
      validateConnection({
        ...connection,
        customDomain: 'http://cdn.example.com',
        allowInsecure: true,
      }).customDomain,
    ).toBe('http://cdn.example.com');
    expect(() =>
      validateConnection({
        ...connection,
        bucketDomains: { 'invalid/name': 'https://cdn.example.com' },
      }),
    ).toThrow();
  });
  it('escapes generated Markdown and HTML snippets', () => {
    expect(markdownLink('[photo].png', 'https://cdn.example.com/(photo).png', true)).toBe(
      '![\\[photo\\].png](https://cdn.example.com/%28photo%29.png)',
    );
    expect(htmlImage('"<name>', 'https://cdn.example.com/?a=1&b=2')).toBe(
      '<img src="https://cdn.example.com/?a=1&amp;b=2" alt="&quot;&lt;name&gt;" />',
    );
  });
  it('keeps at least 420px for the file area while adapting panel widths', () => {
    for (const width of [600, 800, 1000, 1480]) {
      const { left, right } = fitLayout(width, 420, 560, false, true);
      expect(width - left - right).toBeGreaterThanOrEqual(420);
      expect(left === 0 || left >= 180).toBe(true);
      expect(right === 0 || right >= 260).toBe(true);
    }
  });
});

describe('Phase 0 restricted desktop actions', () => {
  it('retains failed clipboard upload sources until they can be retried or cleared', async () => {
    const manager = new TransferManager();
    const failed = await manager.run(
      { name: 'clipboard.png', direction: 'upload' },
      async () => {
        throw new Error('denied');
      },
      () => {},
      undefined,
      { type: 'upload', item: { clipboard: true } },
    );
    for (let index = 0; index < 205; index++)
      await manager.run(
        { name: `task${index}`, direction: 'copy' },
        async () => {},
        () => {},
      );
    expect(manager.list().some((task: { id: string }) => task.id === failed.id)).toBe(true);
    const removed: string[] = [];
    manager.cleanup = async (task: { metadata: { id: string } }) => {
      removed.push(task.metadata.id);
    };
    await manager.clear();
    expect(removed).toContain(failed.id);
  });
  it('stages verified clipboard images and only removes owned and unused files', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'stordock-clipboard-test-'));
    const grants = new Set<string>();
    const uploads = new ClipboardUploads(root, grants);
    const content = Uint8Array.from(Buffer.from('89504e470d0a1a0a', 'hex')).buffer;
    try {
      let invoke: (action: string, input: object) => Promise<unknown> = async () => undefined;
      setupFeatures(
        (_channel: string, handler: typeof invoke) => {
          invoke = handler;
        },
        { clipboardUploads: uploads },
      );
      const item = (await invoke('files:stage-clipboard', { content, mime: 'image/png' })) as {
        path: string;
        name: string;
      };
      expect(grants.has(item.path)).toBe(true);
      expect(item.name).toMatch(/^clipboard-\d{8}-\d{6}\.png$/);
      expect(Buffer.from(await fs.readFile(item.path))).toEqual(Buffer.from(content));
      const outsider = path.join(root, 'keep.txt');
      await fs.writeFile(outsider, 'keep');
      await invoke('files:discard-clipboard', { paths: [outsider] });
      expect(await fs.readFile(outsider, 'utf8')).toBe('keep');
      grants.delete(item.path);
      await invoke('files:discard-clipboard', { paths: [item.path] });
      expect(await fs.stat(item.path)).toBeDefined();
      const recovered = new ClipboardUploads(root, grants);
      recovered.restore(item.path);
      await recovered.remove(item.path);
      await expect(fs.stat(item.path)).rejects.toThrow();
      await expect(
        invoke('files:stage-clipboard', {
          content: new ArrayBuffer(20 * 1024 * 1024 + 1),
          mime: 'image/png',
        }),
      ).rejects.toThrow('20 MB');
      await expect(
        invoke('files:stage-clipboard', { content, mime: 'image/svg+xml' }),
      ).rejects.toThrow('仅支持');
      await expect(
        invoke('files:stage-clipboard', { content: new ArrayBuffer(8), mime: 'image/png' }),
      ).rejects.toThrow('仅支持');
    } finally {
      if (
        path.dirname(root) !== path.resolve(os.tmpdir()) ||
        !path.basename(root).startsWith('stordock-clipboard-test-')
      )
        throw new Error('Invalid cleanup root');
      await fs.rm(root, { recursive: true, force: true });
    }
  });
  it('pauses active transfers and resumes a snapshot through the scheduler', async () => {
    const manager = new TransferManager({ concurrency: 1 });
    let attempts = 0;
    const worker = async (signal: AbortSignal) => {
      if (++attempts === 1)
        await new Promise<void>((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
        );
    };
    const first = manager.run(
      { name: 'a', direction: 'upload', bucket: 'bucket', size: 1 },
      worker,
      () => {},
    );
    const second = manager.run(
      { name: 'b', direction: 'download', bucket: 'bucket', size: 1 },
      async () => {},
      () => {},
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    const paused = await manager.batch('pause-all');
    expect(paused.count).toBe(2);
    await Promise.all([first, second]);
    expect(manager.list().map((task: { status: string }) => task.status)).toEqual([
      'paused',
      'paused',
    ]);
    expect(await manager.batch('resume-all')).toEqual({ count: 2, errors: [] });
    expect(manager.list().every((task: { status: string }) => task.status === 'completed')).toBe(
      true,
    );
  });
  it('retries only failed recoverable tasks and returns per-task failures', async () => {
    const manager = new TransferManager();
    let failed = true;
    await manager.run(
      { name: 'a', direction: 'copy' },
      async () => {
        if (failed) throw new Error('conflict');
      },
      () => {},
    );
    await manager.run(
      { name: 'b', direction: 'copy' },
      async () => {
        throw new Error('still fails');
      },
      () => {},
    );
    failed = false;
    const result = await manager.batch('retry-failed');
    expect(result.count).toBe(2);
    expect(result.errors).toEqual(['still fails']);
    await expect(manager.batch('invalid')).rejects.toThrow();
  });
});
