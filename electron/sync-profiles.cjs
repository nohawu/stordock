const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { JsonStore } = require('./settings-store.cjs');
const { ensureKey } = require('./core.cjs');
const { excludes } = require('./sync.cjs');
function text(value, max, empty = false) {
  if (
    typeof value !== 'string' ||
    (!empty && !value.trim()) ||
    value.length > max ||
    /[\x00-\x1f\x7f]/.test(value)
  )
    throw new Error('同步方案参数无效');
  return value;
}
async function validateProfile(input, connection) {
  if (!input || typeof input !== 'object') throw new Error('同步方案无效');
  const value = {
    name: text(input.name, 100),
    connectionId: connection.id,
    bucket: text(input.bucket, 63),
    prefix: text(input.prefix, 1024, true),
    localRoot: input.localRoot,
    direction: input.direction,
    rules: input.rules,
    strategy: input.strategy || 'mtime',
  };
  if (value.prefix) {
    if (!value.prefix.endsWith('/')) throw new Error('同步路径须以 / 结尾');
    ensureKey(value.prefix, connection.provider === 's3' ? 1024 : 1023);
  }
  if (
    typeof value.localRoot !== 'string' ||
    !path.isAbsolute(value.localRoot) ||
    value.localRoot.length > 4096 ||
    /[\x00-\x1f]/.test(value.localRoot)
  )
    throw new Error('请选择本地绝对目录');
  if (
    !['upload', 'download'].includes(value.direction) ||
    !['mtime', 'md5'].includes(value.strategy)
  )
    throw new Error('同步方向或校验策略无效');
  excludes(value.rules);
  await validateRoot(value.localRoot);
  return value;
}
async function validateRoot(root) {
  if (
    typeof root !== 'string' ||
    !path.isAbsolute(root) ||
    root.length > 4096 ||
    /[\x00-\x1f]/.test(root)
  )
    throw new Error('同步目录路径无效');
  const resolved = path.resolve(root),
    parts = [];
  let current = resolved;
  while (true) {
    parts.unshift(current);
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  for (const item of parts) {
    const stat = await fs.lstat(item);
    if (stat.isSymbolicLink() || !stat.isDirectory())
      throw new Error('同步目录不能包含符号链接或重解析链接');
  }
  return resolved;
}
class SyncProfiles {
  constructor(directory) {
    this.store = new JsonStore(directory, 'sync-profiles.json');
    this.grants = new Set();
  }
  grant(root) {
    this.grants.add(path.resolve(root));
  }
  async list() {
    const rows = await this.store.read([]);
    if (!Array.isArray(rows) || rows.length > 100) throw new Error('同步方案文件格式无效');
    return rows.map(
      ({ id, name, connectionId, bucket, prefix, localRoot, direction, rules, strategy }) => ({
        id,
        name,
        connectionId,
        bucket,
        prefix,
        localRoot,
        direction,
        rules,
        strategy: strategy || 'mtime',
      }),
    );
  }
  async save(input, connection) {
    return this.store.update(async () => {
      const rows = await this.list(),
        previous = input.id && rows.find((row) => row.id === input.id);
      if (input.id && !previous) throw new Error('同步方案不存在');
      const value = await validateProfile(input, connection);
      if (
        !this.grants.has(path.resolve(value.localRoot)) &&
        previous?.localRoot !== value.localRoot
      )
        throw new Error('请先通过目录选择器授权此同步目录');
      if (!previous && rows.length >= 100) throw new Error('最多保存 100 个同步方案');
      const row = { ...value, id: previous?.id || randomUUID() };
      await this.store.write([...rows.filter((item) => item.id !== row.id), row]);
      return row;
    });
  }
  async get(id) {
    const row = (await this.list()).find((item) => item.id === id);
    if (!row) throw new Error('同步方案不存在');
    return row;
  }
  async remove(id) {
    text(id, 100);
    return this.store.update(async () => {
      await this.store.write((await this.list()).filter((item) => item.id !== id));
      return { deleted: true };
    });
  }
}
module.exports = { SyncProfiles, validateProfile, validateRoot };
