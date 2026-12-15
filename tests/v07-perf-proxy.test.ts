import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { tokenizeCode } from '../src/lib/highlight';

const require = createRequire(import.meta.url);
const { validateConnection } = require('../electron/connection.cjs');
const { publicConnection } = require('../electron/core.cjs');
const { ConnectionVault } = require('../electron/vault.cjs');
const archives = require('../electron/archives.cjs');
const { NetworkSettings, agents, prepareAgents } = require('../electron/network.cjs');
const { createS3Client, clearS3ClientCache } = require('../electron/s3.cjs');
const { validBounds } = require('../electron/window-state.cjs');
const { parseZipCentralDirectory } = require('../electron/zip-preview.cjs');
const { httpProxy } = require('./network-fixture.cjs');

function makeSafeStorage() {
  let decryptCalls = 0;
  return {
    get decryptCalls() {
      return decryptCalls;
    },
    async isAsyncEncryptionAvailable() {
      return true;
    },
    getSelectedStorageBackend() {
      return 'gnome_libsecret';
    },
    async encryptStringAsync(text: string) {
      return Buffer.from(`enc:${text}`, 'utf8');
    },
    async decryptStringAsync(buf: Buffer) {
      decryptCalls++;
      const str = buf.toString('utf8');
      if (!str.startsWith('enc:')) throw new Error('bad');
      return { result: str.slice(4) };
    },
  };
}

function buildSyntheticZip(files: { name: string; content: string }[]): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const dataBuf = Buffer.from(file.content, 'utf8');
    const local = Buffer.alloc(30 + nameBuf.length + dataBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    dataBuf.copy(local, 30 + nameBuf.length);
    localParts.push(local);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt32LE(dataBuf.length, 20);
    cd.writeUInt32LE(dataBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);
    cdParts.push(cd);

    offset += local.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

describe('per-connection proxy, main-process caches, and v0.7 features', () => {
  it('validates per-connection proxy, strips password from public metadata, and preserves it in vault + encrypted backup', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stordock-vault-cache-'));
    try {
      const storage = makeSafeStorage();
      const vault = new ConnectionVault(dir, storage);
      const validated = validateConnection({
        name: 'Proxy S3',
        provider: 's3',
        endpoint: 'https://s3.example.com',
        region: 'us-east-1',
        accessKeyId: 'ak-1',
        accessKeySecret: 'sk-1',
        remember: true,
        proxy: {
          mode: 'custom',
          proxyUrl: 'http://127.0.0.1:7890',
          username: 'alice',
          password: 'proxy-secret-value',
        },
      });
      expect(validated.proxy).toEqual({
        mode: 'custom',
        proxyUrl: 'http://127.0.0.1:7890/',
        username: 'alice',
      });
      expect(validated.proxyPassword).toBe('proxy-secret-value');

      const pub = publicConnection(validated);
      expect(pub.proxy).toEqual({
        mode: 'custom',
        proxyUrl: 'http://127.0.0.1:7890/',
        username: 'alice',
        hasPassword: true,
      });
      expect((pub as Record<string, unknown>).proxyPassword).toBeUndefined();

      await vault.save(validated);
      vault.clearCache();
      const first = await vault.get(validated.id);
      const second = await vault.get(validated.id);
      expect(first.proxyPassword).toBe('proxy-secret-value');
      expect(second.proxyPassword).toBe('proxy-secret-value');
      // Cached in memory: safeStorage decrypt runs only once across multiple gets.
      expect(storage.decryptCalls).toBe(1);

      // Encrypted backup preserves proxyPassword; plain config strips it.
      const plain = archives.configuration(first);
      expect((plain as Record<string, unknown>).proxyPassword).toBeUndefined();
      expect(plain.proxy).toEqual({
        mode: 'custom',
        proxyUrl: 'http://127.0.0.1:7890/',
        username: 'alice',
      });
      const encrypted = archives.encrypt([first], 'super-strong-backup-pass');
      const restored = archives.inspect(encrypted, 'super-strong-backup-pass');
      expect(restored.connections[0].proxyPassword).toBe('proxy-secret-value');
      expect(restored.connections[0].proxy.mode).toBe('custom');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('routes per-connection custom proxy independently of global direct mode and redacts proxy password', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stordock-conn-proxy-'));
    const proxy = await httpProxy('bob', 'conn-proxy-password');
    const target = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok-via-proxy');
    });
    await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
    const targetPort = (target.address() as { port: number }).port;
    const netSettings = new NetworkSettings(dir, makeSafeStorage());

    try {
      await netSettings.load(); // global mode is 'direct'
      const proxiedConn = validateConnection({
        name: 'Proxied S3',
        provider: 's3',
        endpoint: `http://127.0.0.1:${targetPort}`,
        region: 'us-east-1',
        accessKeyId: 'ak',
        accessKeySecret: 'sk',
        allowInsecure: true,
        remember: false,
        proxy: {
          mode: 'custom',
          proxyUrl: proxy.url,
          username: 'bob',
          password: 'conn-proxy-password',
        },
      });
      await prepareAgents(proxiedConn);
      const body = await new Promise<string>((resolve, reject) => {
        const req = http.get(
          `http://127.0.0.1:${targetPort}/ping`,
          { agent: agents(proxiedConn).httpAgent },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
          },
        );
        req.on('error', reject);
      });
      expect(body).toBe('ok-via-proxy');
      expect(proxy.requests).toBeGreaterThan(0);
      expect(netSettings.redact('failed with conn-proxy-password')).not.toContain(
        'conn-proxy-password',
      );

      // Direct-override connection bypasses global proxy even if global is custom.
      const directConn = validateConnection({
        name: 'Intranet MinIO',
        provider: 's3',
        endpoint: `http://127.0.0.1:${targetPort}`,
        region: 'us-east-1',
        accessKeyId: 'ak',
        accessKeySecret: 'sk',
        allowInsecure: true,
        remember: false,
        proxy: { mode: 'direct' },
      });
      expect(agents(directConn).id).toContain('conn:');
      expect(agents(directConn)).not.toBe(agents(proxiedConn));
    } finally {
      netSettings.close();
      await proxy.close();
      await new Promise<void>((resolve) => target.close(() => resolve()));
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('persists reusable proxy profiles, routes connections by proxyProfileId, tests reachability, and fails closed if deleted', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stordock-proxy-profiles-'));
    const proxy = await httpProxy('alice', 'profile-secret');
    const proxyUrl = new URL(proxy.url);
    const target = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('via-profile');
    });
    await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
    const targetPort = (target.address() as { port: number }).port;
    const storage = makeSafeStorage();
    const netSettings = new NetworkSettings(dir, storage);

    try {
      await netSettings.load();
      const saved = await netSettings.saveProfile({
        name: 'Office Proxy',
        type: 'http',
        host: proxyUrl.hostname,
        port: Number(proxyUrl.port),
        username: 'alice',
        password: 'profile-secret',
      });
      expect(saved.profile.hasPassword).toBe(true);
      expect(saved.profiles).toHaveLength(1);

      const tested = await netSettings.testProfile({
        name: 'Office Proxy',
        type: 'http',
        host: proxyUrl.hostname,
        port: Number(proxyUrl.port),
      });
      expect(tested.ok).toBe(true);
      expect(tested.latencyMs).toBeGreaterThanOrEqual(1);

      const conn = validateConnection({
        name: 'AWS Prod',
        provider: 's3',
        endpoint: `http://127.0.0.1:${targetPort}`,
        region: 'us-east-1',
        accessKeyId: 'ak',
        accessKeySecret: 'sk',
        allowInsecure: true,
        remember: false,
        proxyProfileId: saved.profile.id,
      });
      await prepareAgents(conn);
      const body = await new Promise<string>((resolve, reject) => {
        const req = http.get(
          `http://127.0.0.1:${targetPort}/check`,
          { agent: agents(conn).httpAgent },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
          },
        );
        req.on('error', reject);
      });
      expect(body).toBe('via-profile');
      expect(proxy.requests).toBeGreaterThan(0);

      // Deleting the profile fails closed instead of silently bypassing proxy.
      await netSettings.deleteProfile(saved.profile.id);
      await expect(prepareAgents(conn)).rejects.toThrow(/代理档案不存在/);
    } finally {
      netSettings.close();
      await proxy.close();
      await new Promise<void>((resolve) => target.close(() => resolve()));
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('reuses cached S3Client instances for identical connection identity and invalidates on change', () => {
    clearS3ClientCache();
    const base = {
      id: 'c1',
      endpoint: 'http://127.0.0.1:9000',
      region: 'us-east-1',
      accessKeyId: 'ak',
      accessKeySecret: 'sk',
      forcePathStyle: true,
    };
    const a = createS3Client(base);
    const b = createS3Client({ ...base });
    const c = createS3Client({ ...base, region: 'ap-east-1' });
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    clearS3ClientCache();
  });

  it('validates window bounds and falls back when off-screen or undersized', () => {
    const mockScreen = {
      getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    };
    expect(
      validBounds({ x: 100, y: 80, width: 1200, height: 800, maximized: false }, mockScreen),
    ).toEqual({ x: 100, y: 80, width: 1200, height: 800, maximized: false });
    expect(validBounds({ x: 100, y: 80, width: 400, height: 300 }, mockScreen)).toBeNull();
    const offscreen = validBounds({ x: 4000, y: 200, width: 1200, height: 800 }, mockScreen);
    expect(offscreen).toEqual({ width: 1200, height: 800, maximized: false });
  });

  it('highlights syntax without mutating a single character and skips oversized files', () => {
    const samples: [string, string][] = [
      ['config.json', '{"name":"StorDock","count":42,"ok":true,"nil":null}'],
      ['app.ts', '// comment\nexport const fn = async (x: number) => `val=${x}`;\n'],
      ['query.sql', 'SELECT id, name FROM objects WHERE size > 100 -- active\n'],
      ['deploy.yml', '# env\nregion: cn-hangzhou\nretries: 3\nenabled: true\n'],
      ['server.log', '2026-12-07 14:00:00 ERROR failed\n2026-12-07 14:00:01 INFO ok\n'],
    ];
    for (const [file, code] of samples) {
      const tokens = tokenizeCode(code, file);
      expect(tokens).not.toBeNull();
      expect(tokens!.map((t) => t.text).join('')).toBe(code);
      expect(tokens!.some((t) => t.kind !== 'plain')).toBe(true);
    }
    expect(tokenizeCode('a'.repeat(130_000), 'huge.json')).toBeNull();
  });

  it('parses remote ZIP central directory from tail range without full download', async () => {
    const zipBuf = buildSyntheticZip([
      { name: 'docs/', content: '' },
      { name: 'docs/readme.md', content: '# Hello StorDock\n' },
      { name: 'assets/data.json', content: '{"ok":true}' },
    ]);
    let extraReads = 0;
    const listing = await parseZipCentralDirectory(
      zipBuf,
      0,
      zipBuf.length,
      async (start: number, end: number) => {
        extraReads++;
        return zipBuf.subarray(start, end + 1);
      },
    );
    expect(extraReads).toBe(0);
    expect(listing.totalEntries).toBe(3);
    expect(listing.truncated).toBe(false);
    expect(listing.entries.map((e: { name: string }) => e.name)).toEqual([
      'docs/',
      'docs/readme.md',
      'assets/data.json',
    ]);
    expect(listing.entries[0].directory).toBe(true);
    expect(listing.entries[1].uncompressedSize).toBe(17);
  });
});
