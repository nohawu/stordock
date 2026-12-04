const fs = require('node:fs/promises');
const path = require('node:path');
const { collectUploads } = require('./files.cjs');
const { validateRelativePath } = require('./operations.cjs');
const { safeFilename, ensureKey } = require('./core.cjs');
const { taskManager } = require('./tasks.cjs');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
function excludes(text) {
  if (typeof text !== 'string' || text.length > 8192) throw new Error('排除规则过长');
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((glob) => {
      if (glob.includes('..') || glob.startsWith('/') || glob.includes('\\'))
        throw new Error('排除规则必须为相对路径');
      let pattern = '';
      for (let index = 0; index < glob.length; index++) {
        const character = glob[index];
        if (character === '*' && glob[index + 1] === '*') {
          if (glob[index + 2] === '/') {
            pattern += '(?:.*/)?';
            index += 2;
          } else {
            pattern += '.*';
            index++;
          }
        } else if (character === '*') pattern += '[^/]*';
        else if (character === '?') pattern += '[^/]';
        else pattern += character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }
      return new RegExp(`^(?:${glob.includes('/') ? '' : '(?:.*/)?'}${pattern})$`);
    });
}
async function prepareSync(
  provider,
  connection,
  bucket,
  prefix,
  root,
  direction,
  rules,
  strategy = 'mtime',
) {
  if (!['mtime', 'md5'].includes(strategy)) throw new Error('同步校验策略无效');
  await require('./sync-profiles.cjs')
    .validateRoot(root)
    .catch(() => {
      throw new Error('同步根目录已变化或包含符号链接，请重新比较');
    });
  if (!['upload', 'download'].includes(direction)) throw new Error('同步方向无效');
  if (typeof prefix !== 'string' || (prefix && !prefix.endsWith('/')))
    throw new Error('同步路径无效');
  if (prefix) ensureKey(prefix, connection.provider === 's3' ? 1024 : 1023);
  const ignored = excludes(rules),
    ignore = (key) => ignored.some((pattern) => pattern.test(key));
  const stat = await fs.lstat(root);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('请选择普通目录');
  const local = new Map();
  for (const item of await collectUploads([{ path: root, relativePath: 'root' }], {
    ignore: (relative) =>
      relative.startsWith('root/') &&
      (ignore(relative.slice(5)) || ignore(relative.slice(5) + '/')),
  })) {
    const relative = item.relativePath.slice(5);
    if (item.directory || ignore(relative)) continue;
    const stat = await fs.lstat(item.path);
    local.set(relative, { path: item.path, size: stat.size, mtimeMs: stat.mtimeMs });
  }
  const remote = new Map(),
    sdk = provider.client(connection, bucket),
    seen = new Set();
  let cursor,
    scanned = 0;
  do {
    const page = await sdk.listV2({ prefix, 'max-keys': 1000, 'continuation-token': cursor });
    scanned += (page.objects || []).length;
    if (scanned > 100000) throw new Error('单次同步最多扫描 100000 个远端对象');
    for (const object of page.objects || []) {
      if (!object.name.startsWith(prefix)) throw new Error('服务返回了同步目录外的对象');
      const relative = object.name.slice(prefix.length);
      if (!relative || relative.endsWith('/') || ignore(relative)) continue;
      remote.set(relative, {
        key: object.name,
        size: Number(object.size),
        etag: object.etag,
        lastModified: object.lastModified,
      });
      if (remote.size > 100000) throw new Error('单次同步最多扫描 100000 个远端文件');
    }
    cursor = page.isTruncated ? page.nextContinuationToken : undefined;
    if (cursor && seen.has(cursor)) throw new Error('远端返回了重复分页标记');
    seen.add(cursor);
  } while (cursor);
  const items = [];
  for (const [relative, source] of direction === 'upload' ? local : remote) {
    validateRelativePath(relative);
    if (relative.split('/').some((part) => safeFilename(part) !== part))
      throw new Error(`文件名无法安全映射到本地：${relative}`);
    const destination = (direction === 'upload' ? remote : local).get(relative);
    const sourceTime = direction === 'upload' ? source.mtimeMs : Date.parse(source.lastModified);
    const targetTime =
      direction === 'upload' ? Date.parse(destination?.lastModified) : destination?.mtimeMs;
    let action = !destination
      ? 'create'
      : source.size !== destination.size || sourceTime > targetTime + 1000
        ? 'update'
        : 'skip';
    let checksum;
    if (
      strategy === 'md5' &&
      local.has(relative) &&
      remote.has(relative) &&
      /^[a-f0-9]{32}$/i.test(String(remote.get(relative).etag).replaceAll('"', ''))
    ) {
      checksum = await localMd5(local.get(relative));
      action =
        checksum === String(remote.get(relative).etag).replaceAll('"', '').toLowerCase()
          ? 'skip'
          : 'update';
    }
    items.push({
      checksum,
      relative,
      action,
      size: source.size,
      local: local.get(relative),
      remote: remote.get(relative),
    });
  }
  return {
    root,
    rootFingerprint: { dev: stat.dev, ino: stat.ino },
    bucket,
    prefix,
    direction,
    strategy,
    items,
    count: items.filter((item) => item.action !== 'skip').length,
    size: items.filter((item) => item.action !== 'skip').reduce((sum, item) => sum + item.size, 0),
  };
}
async function localMd5(snapshot, signal) {
  const before = await fs.lstat(snapshot.path);
  if (
    before.isSymbolicLink() ||
    !before.isFile() ||
    before.size !== snapshot.size ||
    before.mtimeMs !== snapshot.mtimeMs
  )
    throw new Error('本地文件已变化，请重新比较');
  const hash = createHash('md5'),
    stream = createReadStream(snapshot.path, { signal });
  for await (const chunk of stream) hash.update(chunk);
  const after = await fs.lstat(snapshot.path);
  if (after.isSymbolicLink() || after.size !== before.size || after.mtimeMs !== before.mtimeMs)
    throw new Error('本地文件在校验中变化，请重新比较');
  return hash.digest('hex');
}
async function validateSyncItem(provider, connection, guard, signal, createParents = false) {
  signal?.throwIfAborted();
  const { root, bucket, relative, local, remote } = guard;
  if (
    guard.identity &&
    guard.identity !==
      JSON.stringify([
        connection.provider,
        connection.endpoint,
        connection.region,
        connection.forcePathStyle,
      ])
  )
    throw new Error('连接目标已更改，请重新比较');
  validateRelativePath(relative);
  await require('./sync-profiles.cjs')
    .validateRoot(root)
    .catch(() => {
      throw new Error('同步根目录已变化或包含符号链接，请重新比较');
    });
  const target = path.resolve(root, ...relative.split('/'));
  if (guard.rootFingerprint) {
    const stat = await fs.lstat(root);
    if (stat.dev !== guard.rootFingerprint.dev || stat.ino !== guard.rootFingerprint.ino)
      throw new Error('同步根目录已变化，请重新比较');
  }
  if (!target.startsWith(path.resolve(root) + path.sep)) throw new Error('同步路径越界');
  let directory = path.resolve(root);
  for (const part of path
    .relative(directory, path.dirname(target))
    .split(path.sep)
    .filter(Boolean)) {
    directory = path.join(directory, part);
    try {
      const stat = await fs.lstat(directory);
      if (stat.isSymbolicLink() || !stat.isDirectory())
        throw new Error('同步目录已变化或包含符号链接');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (createParents) {
        await fs.mkdir(directory).catch((error) => {
          if (error.code !== 'EEXIST') throw error;
        });
        const stat = await fs.lstat(directory);
        if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('同步目录包含符号链接');
      }
    }
  }
  try {
    const stat = await fs.lstat(target);
    if (
      !local ||
      stat.isSymbolicLink() ||
      !stat.isFile() ||
      stat.size !== local.size ||
      stat.mtimeMs !== local.mtimeMs
    )
      throw new Error(`本地文件已变化：${relative}，请重新比较`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (local) throw new Error(`本地文件已变化：${relative}，请重新比较`);
  }
  if (guard.checksum && local && (await localMd5(local, signal)) !== guard.checksum)
    throw new Error('本地校验值已变化，请重新比较');
  if (remote) {
    const head = await provider.client(connection, bucket).head(remote.key, { signal });
    if (
      !remote.etag ||
      String(head.res.headers.etag).replaceAll('"', '') !==
        String(remote.etag).replaceAll('"', '') ||
      Number(head.res.headers['content-length']) !== remote.size
    )
      throw new Error(`远端文件已变化：${relative}，请重新比较`);
  }
  signal?.throwIfAborted();
  return target;
}
async function executeSync(
  provider,
  connection,
  plan,
  emit,
  control = { cancelled: false, ids: new Set() },
) {
  const summary = {
    completed: 0,
    failed: 0,
    skipped: plan.items.filter((item) => item.action === 'skip').length,
    cancelled: 0,
    paused: 0,
    remaining: 0,
  };
  const pending = plan.items.filter((item) => item.action !== 'skip');
  const identity = JSON.stringify([
    connection.provider,
    connection.endpoint,
    connection.region,
    connection.forcePathStyle,
  ]);
  const guardFor = (item) => ({
    ...item,
    root: plan.root,
    bucket: plan.bucket,
    rootFingerprint: plan.rootFingerprint,
    identity,
  });
  // Preflight the entire plan before any write; queue workers recheck these snapshots again.
  let checked = 0;
  try {
    await Promise.all(
      Array.from({ length: Math.min(taskManager.concurrency, pending.length) }, async () => {
        while (!control.cancelled && checked < pending.length) {
          const item = pending[checked++];
          await validateSyncItem(provider, connection, guardFor(item), control.controller?.signal);
        }
      }),
    );
  } catch (error) {
    if (!control.cancelled) throw error;
  }
  if (control.cancelled) return { ...summary, remaining: pending.length };
  let next = 0,
    unstarted = 0;
  await Promise.all(
    Array.from({ length: Math.min(taskManager.concurrency, pending.length) }, async () => {
      while (!control.cancelled && next < pending.length) {
        const item = pending[next++],
          guard = guardFor(item);
        const targetConnection = await provider.refreshConnection(connection, plan.bucket);
        if (control.cancelled) {
          unstarted++;
          break;
        }
        const events = [];
        const report = (task) => {
          control.ids.add(task.id);
          events.push(task);
          emit(task);
        };
        if (plan.direction === 'upload') {
          const result = await provider.upload(
            targetConnection,
            plan.bucket,
            plan.prefix,
            [
              {
                path: item.local.path,
                name: item.relative,
                relativePath: item.relative,
                expectedEtag: item.remote?.etag,
                syncGuard: guard,
              },
            ],
            report,
            item.action === 'update' ? 'overwrite' : 'reject',
          );
          summary.completed += result.completed;
          summary.failed += result.failed;
          summary.cancelled += result.cancelled || 0;
          summary.paused += result.paused || 0;
          summary.skipped += result.skipped || 0;
        } else {
          const target = path.resolve(plan.root, ...item.relative.split('/'));
          await provider.download(
            targetConnection,
            plan.bucket,
            [{ ...item.remote, kind: 'file', expectedEtag: item.remote.etag, syncGuard: guard }],
            target,
            report,
          );
          const status = events.at(-1)?.status;
          summary[
            status === 'completed'
              ? 'completed'
              : status === 'cancelled'
                ? 'cancelled'
                : status === 'paused'
                  ? 'paused'
                  : 'failed'
          ]++;
        }
        control.onProgress?.({ ...summary, total: pending.length });
      }
    }),
  );
  summary.remaining = pending.length - next + unstarted;
  return summary;
}
module.exports = { excludes, prepareSync, executeSync, validateSyncItem, localMd5 };
