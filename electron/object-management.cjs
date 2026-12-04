const { ensureKey } = require('./core.cjs');
const advanced = require('./advanced.cjs');
const { expandObjects } = require('./operations.cjs');
const { taskManager } = require('./tasks.cjs');
const classes = {
  s3: [
    'STANDARD',
    'STANDARD_IA',
    'ONEZONE_IA',
    'INTELLIGENT_TIERING',
    'GLACIER',
    'GLACIER_IR',
    'DEEP_ARCHIVE',
  ],
  aliyun: ['Standard', 'IA', 'Archive', 'ColdArchive', 'DeepColdArchive'],
};
function validateDefaults(input = {}, provider = 'aliyun') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('上传属性无效');
  const result = {};
  if (input.storageClass) {
    if (!classes[provider]?.includes(input.storageClass)) throw new Error('存储类型无效');
    result.storageClass = input.storageClass;
  }
  if (input.acl) {
    if (!['private', 'public-read', 'public-read-write'].includes(input.acl))
      throw new Error('ACL 无效');
    result.acl = input.acl;
  }
  if (input.cacheControl !== undefined) {
    const checked = advanced.validatePatch({
      etag: 'validation',
      metadata: {},
      cacheControl: input.cacheControl,
    });
    result.cacheControl = checked.cacheControl;
  }
  if (input.metadata !== undefined)
    result.metadata = advanced.validatePatch({
      etag: 'validation',
      metadata: input.metadata,
    }).metadata;
  return result;
}
function validateBatch(input, provider) {
  if (
    !input ||
    typeof input !== 'object' ||
    !['properties', 'tags', 'storage'].includes(input.kind)
  )
    throw new Error('批量修改类型无效');
  if (input.kind === 'tags') {
    const values = advanced.pairs(input.values, 10);
    if (Object.values(values).some((value) => value.length > 256))
      throw new Error('标签值不能超过 256 字符');
    return {
      kind: 'tags',
      values,
      mode: input.mode === 'merge' ? 'merge' : 'replace',
    };
  }
  if (input.kind === 'storage') {
    const defaults = validateDefaults({ storageClass: input.storageClass }, provider);
    if (!defaults.storageClass) throw new Error('请选择存储类型');
    return { kind: 'storage', storageClass: defaults.storageClass };
  }
  const patch = input.patch;
  if (
    !patch ||
    typeof patch !== 'object' ||
    Array.isArray(patch) ||
    Object.keys(patch).some(
      (key) =>
        ![
          'contentType',
          'cacheControl',
          'contentDisposition',
          'contentEncoding',
          'contentLanguage',
          'expires',
          'metadata',
        ].includes(key),
    ) ||
    !Object.keys(patch).length
  )
    throw new Error('请至少设置一个有效属性');
  const checked = advanced.validatePatch({
    ...patch,
    etag: 'validation',
    metadata: patch.metadata === undefined ? {} : patch.metadata,
  });
  return {
    kind: 'properties',
    patch: Object.fromEntries(Object.keys(patch).map((key) => [key, checked[key]])),
    mode: input.mode === 'merge' ? 'merge' : 'replace',
  };
}
async function prepareBatch(provider, connection, bucket, objects, change) {
  const values = validateBatch(change, connection.provider),
    entries = (await expandObjects(provider, connection, bucket, objects)).filter(
      (item) => item.kind === 'file',
    );
  if (!entries.length) throw new Error('所选范围没有可修改的文件');
  if (entries.some((item) => !item.etag || !Number.isSafeInteger(item.size) || item.size < 0))
    throw new Error('服务未返回有效 ETag 或大小，已停止');
  return {
    entries,
    values,
    count: entries.length,
    size: entries.reduce((sum, item) => sum + item.size, 0),
  };
}
async function executeBatch(
  provider,
  connection,
  bucket,
  plan,
  emit,
  control = { cancelled: false, ids: new Set() },
) {
  const result = { completed: 0, failed: 0, cancelled: 0, remaining: 0 },
    entries = plan.entries;
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(taskManager.concurrency, entries.length) }, async () => {
      while (!control.cancelled && next < entries.length) {
        const item = entries[next++];
        const task = await taskManager.run(
          {
            connectionId: connection.id,
            bucket,
            name: item.key,
            direction: 'edit',
            size: item.size,
          },
          async (signal, report) => {
            signal.throwIfAborted();
            const info = await provider.objectInfo(connection, bucket, item.key);
            if (!advanced.sameEtag(info.etag, item.etag) || info.size !== item.size)
              throw new Error('对象已变化，请重新预览批量修改');
            const change = plan.values;
            if (change.kind === 'tags') {
              const previous =
                change.mode === 'merge'
                  ? await advanced.tags(provider, connection, bucket, item.key)
                  : {};
              signal.throwIfAborted();
              await advanced.tags(provider, connection, bucket, item.key, {
                ...previous,
                ...change.values,
              });
            } else {
              const patch =
                change.kind === 'storage' ? { storageClass: change.storageClass } : change.patch;
              const metadata =
                patch.metadata === undefined
                  ? info.metadata
                  : change.mode === 'merge'
                    ? { ...info.metadata, ...patch.metadata }
                    : patch.metadata;
              signal.throwIfAborted();
              await advanced.editProperties(
                provider,
                connection,
                bucket,
                item.key,
                {
                  ...info,
                  ...patch,
                  metadata,
                  etag: item.etag,
                  storageClass:
                    patch.storageClass ||
                    (connection.provider === 's3' && info.storageClass === 'Standard'
                      ? 'STANDARD'
                      : info.storageClass),
                },
                signal,
              );
            }
            report({ progress: 100 });
          },
          (task) => {
            control.ids.add(task.id);
            emit(task);
          },
        );
        result[
          task.status === 'completed'
            ? 'completed'
            : task.status === 'cancelled'
              ? 'cancelled'
              : 'failed'
        ]++;
        control.onProgress?.({ ...result, total: entries.length });
      }
    }),
  );
  result.remaining = entries.length - next;
  return result;
}
async function createText(provider, connection, bucket, key, content) {
  ensureKey(key, connection.provider === 's3' ? 1024 : 1023);
  if (
    key.endsWith('/') ||
    typeof content !== 'string' ||
    Buffer.byteLength(content) > 1048576 ||
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(content)
  )
    throw new Error('新建文件须为 1 MB 以内 UTF-8 文本');
  const sdk = provider.client(connection, bucket);
  await provider.assertNoOverwrite(connection, bucket, sdk);
  await sdk.put(key, Buffer.from(content), {
    headers: { 'x-oss-forbid-overwrite': 'true', 'Content-Type': 'text/plain; charset=utf-8' },
  });
  return { created: true };
}
class FolderStatistics {
  jobs = new Map();
  cache = new Map();
  cancel(id) {
    this.jobs.get(id)?.abort();
  }
  async scan(provider, connection, bucket, prefix, revision, id, progress = () => {}) {
    if (typeof prefix !== 'string' || !prefix.endsWith('/')) throw new Error('请选择文件夹');
    ensureKey(prefix, connection.provider === 's3' ? 1024 : 1023);
    if (
      typeof id !== 'string' ||
      !/^[\da-f-]{36}$/i.test(id) ||
      this.jobs.has(id) ||
      this.jobs.size >= 4
    )
      throw new Error('统计请求无效或过多');
    const key = JSON.stringify([
      connection.id,
      connection.provider,
      connection.endpoint,
      connection.region,
      connection.forcePathStyle,
      bucket,
      prefix,
      revision,
    ]);
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return { ...cached.value, cached: true };
    const controller = new AbortController(),
      signal = controller.signal;
    this.jobs.set(id, controller);
    const sdk = provider.client(connection, bucket),
      cancel = () => sdk.cancel?.();
    signal.addEventListener('abort', cancel, { once: true });
    let cursor;
    const seen = new Set(),
      keys = new Set(),
      result = { scanned: 0, count: 0, size: 0 };
    try {
      do {
        signal.throwIfAborted();
        const page = await sdk.listV2(
          { prefix, 'max-keys': 1000, 'continuation-token': cursor },
          { signal },
        );
        signal.throwIfAborted();
        for (const object of page.objects || []) {
          if (typeof object.name !== 'string' || !object.name.startsWith(prefix))
            throw new Error('服务返回目录外对象');
          if (keys.has(object.name)) continue;
          keys.add(object.name);
          result.scanned++;
          if (result.scanned > 100000) throw new Error('最多统计 100000 个对象，请分目录统计');
          if (!object.name.endsWith('/')) {
            const size = Number(object.size);
            if (
              !Number.isSafeInteger(size) ||
              size < 0 ||
              !Number.isSafeInteger(result.size + size)
            )
              throw new Error('服务返回无效大小');
            result.count++;
            result.size += size;
          }
        }
        progress({ requestId: id, ...result });
        cursor = page.isTruncated ? page.nextContinuationToken : undefined;
        if (page.isTruncated && (!cursor || seen.has(cursor)))
          throw new Error('服务返回无效分页标记');
        seen.add(cursor);
      } while (cursor);
      this.cache.set(key, { expires: Date.now() + 30000, value: { ...result } });
      if (this.cache.size > 100) this.cache.delete(this.cache.keys().next().value);
      return result;
    } finally {
      signal.removeEventListener('abort', cancel);
      this.jobs.delete(id);
    }
  }
}
module.exports = {
  classes,
  validateDefaults,
  validateBatch,
  prepareBatch,
  executeBatch,
  createText,
  FolderStatistics,
};
