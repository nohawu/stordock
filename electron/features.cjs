const fs = require('node:fs/promises');
const { randomUUID, createHash } = require('node:crypto');
const { safeFilename, ensureKey } = require('./core.cjs');
const { taskManager } = require('./tasks.cjs');
const { clearClientCaches } = require('./providers.cjs');

const lazy = (mod) => {
  let cached;
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (!cached) cached = require(mod);
        return cached[prop];
      },
    },
  );
};
const advanced = lazy('./advanced.cjs');
const archives = lazy('./archives.cjs');
const buckets = lazy('./buckets.cjs');
const cliConfig = lazy('./cli-config.cjs');
const objectFeatures = lazy('./object-features.cjs');
const management = lazy('./object-management.cjs');
const prepareOperation = (...args) => require('./operations.cjs').prepareOperation(...args);
const executeMigration = (...args) => require('./migration.cjs').executeMigration(...args);
const prepareSync = (...args) => require('./sync.cjs').prepareSync(...args);
const executeSync = (...args) => require('./sync.cjs').executeSync(...args);
function snapshot(value) {
  const canonical = (value) =>
    Array.isArray(value)
      ? value.map(canonical)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, canonical(value[key])]),
          )
        : value;
  return createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex');
}
const identity = (connection) =>
  JSON.stringify([
    connection.id,
    connection.provider,
    connection.endpoint,
    connection.region,
    connection.bucket,
    connection.forcePathStyle,
  ]);
function setupFeatures(handle, context) {
  const {
    vault,
    connectionFor,
    providerFor,
    emit,
    dialog,
    window: mainWindow,
    serialize,
    refresh,
    updates,
    clipboardUploads,
    media,
    openExternal,
    syncProfiles,
    network,
    notifications,
  } = context;
  const plans = new Map();
  const uploadSnapshots = new Map();
  const statistics = new management.FolderStatistics(),
    batches = new Map();
  const syncs = new Map();
  const runBatch = (kind, operation) =>
    notifications
      ? notifications.run(kind, (progress) =>
          operation((task) => {
            progress(task);
            emit(task);
          }),
        )
      : operation(emit);
  function save(type, value) {
    for (const [id, plan] of plans) if (plan.expires < Date.now()) plans.delete(id);
    if (plans.size >= 20) throw new Error('待确认任务过多，请先完成或等待旧任务过期');
    const id = `${type}-${randomUUID()}`;
    plans.set(id, { type, value, expires: Date.now() + 600000 });
    return id;
  }
  function take(id, type) {
    const plan = plans.get(id);
    plans.delete(id);
    if (!plan || plan.type !== type || plan.expires < Date.now())
      throw new Error('操作确认已过期，请重新准备');
    return plan.value;
  }
  async function remote(input) {
    if (!input || typeof input !== 'object') throw new Error('参数无效');
    const connection = await connectionFor(input.connectionId, input.bucket);
    if (input.key !== undefined) ensureKey(input.key, connection.provider === 's3' ? 1024 : 1023);
    return { connection, provider: providerFor(connection) };
  }
  handle('feature:invoke', async (action, input = {}) => {
    if (typeof action !== 'string' || !input || typeof input !== 'object' || Array.isArray(input))
      throw new Error('功能参数无效');
    if (action.startsWith('bucket:')) {
      if (input.planId && action !== 'bucket:execute' && action !== 'bucket:prepare') {
        const plan = plans.get(input.planId);
        if (!plan || plan.type !== 'bucket' || plan.value.kind !== action.slice('bucket:'.length))
          throw new Error('操作动作与预览计划不匹配，请重新预览');
        action = 'bucket:execute';
      }
      if (action === 'bucket:execute') {
        const plan = take(input.planId, 'bucket');
        const { connection, provider } = await remote(plan);
        if (identity(connection) !== plan.identity)
          throw new Error('连接目标已更改，请重新预览操作');
        if (plan.kind === 'delete' && input.confirmation !== plan.bucket)
          throw new Error('请输入完整 Bucket 名称确认删除');
        if (plan.kind === 'abort-uploads') {
          if (input.confirmation !== plan.bucket) throw new Error('请输入 Bucket 名称确认清理分片');
          const results = [];
          for (const item of plan.values) {
            if (buckets.localUpload(connection.id, plan.bucket, item.uploadId, item.key)) {
              results.push({ key: item.key, error: '本地任务正在使用，已跳过' });
              continue;
            }
            try {
              await provider
                .client(connection, plan.bucket)
                .abortMultipartUpload(item.key, item.uploadId);
              results.push({ key: item.key });
            } catch (error) {
              results.push({ key: item.key, error: error.code || error.name });
            }
          }
          return { results };
        }
        if (
          plan.kind !== 'create' &&
          snapshot(await buckets.read(provider, connection, plan.bucket, plan.kind)) !==
            plan.beforeHash
        )
          throw new Error('存储桶配置已变化，请重新读取并预览');
        await buckets.write(provider, connection, plan.bucket, plan.kind, plan.values);
        return { saved: true };
      }
      if (action === 'bucket:prepare') {
        const { connection, provider } = await remote(input);
        const kind = input.kind;
        let values, before;
        if (kind === 'abort-uploads') {
          if (!Array.isArray(input.values) || !input.values.length || input.values.length > 200)
            throw new Error('单次请选择 1–200 个未完成分片');
          const used = new Set();
          values = input.values.map((item) => {
            if (!item || typeof item !== 'object') throw new Error('未完成分片参数无效');
            ensureKey(item.key, connection.provider === 's3' ? 1024 : 1023);
            buckets.text(item.uploadId);
            const issued = uploadSnapshots.get(`${connection.id}/${input.bucket}/${item.uploadId}`);
            if (
              !issued ||
              issued.key !== item.key ||
              issued.expires < Date.now() ||
              used.has(item.uploadId)
            )
              throw new Error('分片列表已过期或包含重复项，请刷新后重新选择');
            if (buckets.localUpload(connection.id, input.bucket, item.uploadId, item.key))
              throw new Error('所选分片正由本地任务使用，请取消选择');
            used.add(item.uploadId);
            return { key: item.key, uploadId: item.uploadId };
          });
        } else {
          values = buckets.validateChange(kind, input.values, connection);
          before =
            kind === 'create' ? null : await buckets.read(provider, connection, input.bucket, kind);
        }
        const id = save('bucket', {
          connectionId: connection.id,
          bucket: input.bucket,
          kind,
          values,
          identity: identity(connection),
          beforeHash: before === undefined ? undefined : snapshot(before),
        });
        return { id, before, after: values, count: kind === 'abort-uploads' ? values.length : 1 };
      }
      if (input.values !== undefined) throw new Error('修改前请先预览操作计划');
      const kind = action.slice('bucket:'.length);
      const { connection, provider } = await remote(input);
      const result = await buckets.read(provider, connection, input.bucket, kind, input);
      if (kind === 'list-uploads')
        for (const item of result.uploads) {
          if (uploadSnapshots.size >= 2000)
            uploadSnapshots.delete(uploadSnapshots.keys().next().value);
          uploadSnapshots.set(`${connection.id}/${input.bucket}/${item.uploadId}`, {
            key: item.key,
            expires: Date.now() + 600000,
          });
        }
      return result;
    }
    switch (action) {
      case 'links:open': {
        buckets.text(input.url, 4096);
        const url = new URL(input.url);
        if (!['http:', 'https:', 'mailto:'].includes(url.protocol) || url.username || url.password)
          throw new Error('不支持打开此链接');
        await openExternal(url.href);
        return;
      }
      case 'object:preview-range': {
        const { connection, provider } = await remote(input);
        return require('./media.cjs').range(
          provider,
          connection,
          input.bucket,
          input.key,
          input.position,
          input.etag,
        );
      }
      case 'object:preview-url': {
        const { connection } = await remote(input);
        return media.issue(connection, input.bucket, input.key);
      }
      case 'object:preview-zip': {
        const { connection, provider } = await remote(input);
        return require('./zip-preview.cjs').previewZip(
          provider,
          connection,
          input.bucket,
          input.key,
        );
      }
      case 'object:thumbnail': {
        const { connection } = await remote(input);
        return media.thumbnail(connection, input.bucket, input.key);
      }
      case 'object:prepare-text': {
        const { connection, provider } = await remote(input),
          values = objectFeatures.validateText(input),
          info = await provider.objectInfo(connection, input.bucket, input.key);
        if (
          !require('./media.cjs').isText(input.key, info.contentType) ||
          !Number.isSafeInteger(info.size) ||
          info.size < 0 ||
          info.size > 1024 * 1024
        )
          throw new Error('该对象不是 1 MB 以内可编辑文本');
        if (!require('./advanced.cjs').sameEtag(info.etag, values.etag))
          throw new Error('对象已变化，请刷新后重新编辑');
        const id = save('text-edit', { ...input, ...values, identity: identity(connection) });
        return { id, beforeSize: info.size, afterSize: Buffer.byteLength(values.content, 'utf8') };
      }
      case 'object:save-text': {
        const plan = take(input.planId, 'text-edit');
        if (input.confirmation !== '保存') throw new Error('请确认覆盖当前文本内容');
        const { connection, provider } = await remote(plan);
        if (identity(connection) !== plan.identity) throw new Error('连接目标已改变，请重新编辑');
        return objectFeatures.saveText(provider, connection, plan.bucket, plan.key, plan);
      }
      case 'object:acl': {
        if (input.values !== undefined) throw new Error('请先预览对象权限修改');
        const { connection, provider } = await remote(input);
        return objectFeatures.objectAcl(provider, connection, input.bucket, input.key);
      }
      case 'object:prepare-acl': {
        const { connection, provider } = await remote(input),
          values = { acl: buckets.acl(input.acl, connection.provider !== 's3'), etag: input.etag },
          before = await objectFeatures.objectAcl(provider, connection, input.bucket, input.key);
        const id = save('object-acl', {
          connectionId: connection.id,
          bucket: input.bucket,
          key: input.key,
          values,
          identity: identity(connection),
          beforeHash: snapshot(before),
        });
        return { id, before, after: values };
      }
      case 'object:save-acl': {
        const plan = take(input.planId, 'object-acl');
        if (input.confirmation !== '修改权限') throw new Error('请确认修改对象权限');
        const { connection, provider } = await remote(plan);
        if (
          identity(connection) !== plan.identity ||
          snapshot(await objectFeatures.objectAcl(provider, connection, plan.bucket, plan.key)) !==
            plan.beforeHash
        )
          throw new Error('对象或权限已变化，请重新预览');
        return objectFeatures.objectAcl(provider, connection, plan.bucket, plan.key, plan.values);
      }
      case 'object:signed-url':
      case 'object:signed-put-url': {
        const { connection, provider } = await remote(input);
        return objectFeatures.signed(provider, connection, input.bucket, {
          ...input,
          method: action === 'object:signed-put-url' ? 'PUT' : 'GET',
        });
      }
      case 'connections:detect-cli': {
        const picked = await dialog.showOpenDialog(mainWindow(), {
          title: '选择 AWS / OSS CLI 配置（只读预览）',
          properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'CLI 配置', extensions: ['*'] }],
        });
        if (picked.canceled || !picked.filePaths.length) return;
        const result = await cliConfig.inspectFiles(picked.filePaths);
        const id = save('cli-import', result);
        return {
          id,
          profiles: result.connections.map((item, index) => ({
            index,
            name: item.name,
            provider: item.provider,
            region: item.region,
            endpoint: item.endpoint,
            allowInsecure: item.allowInsecure,
          })),
        };
      }
      case 'connections:import-cli': {
        const result = take(input.planId, 'cli-import');
        if (
          !Array.isArray(input.indices) ||
          !input.indices.length ||
          input.indices.length > 100 ||
          new Set(input.indices).size !== input.indices.length ||
          input.indices.some(
            (index) => !Number.isInteger(index) || index < 0 || index >= result.connections.length,
          )
        )
          throw new Error('请选择有效 Profile');
        await cliConfig.recheck(result.fingerprints);
        if (
          input.indices.some((index) => result.connections[index].allowInsecure) &&
          input.allowInsecure !== true
        )
          throw new Error('导入 HTTP 服务前需要明确允许未加密连接');
        return serialize(async () => ({
          connections: await vault.importMany(
            input.indices.map((index) => result.connections[index]),
          ),
        }));
      }
      case 'transfers:pause-all':
      case 'transfers:resume-all':
      case 'transfers:retry-failed':
        return taskManager.batch(action.slice('transfers:'.length));
      case 'files:stage-clipboard':
        return clipboardUploads.stage(input);
      case 'files:discard-clipboard':
        return clipboardUploads.discard(input.paths);
      case 'object:edit': {
        const { provider, connection } = await remote(input);
        return advanced.editProperties(provider, connection, input.bucket, input.key, input.patch);
      }
      case 'object:new-text': {
        const { provider, connection } = await remote(input);
        return management.createText(provider, connection, input.bucket, input.key, input.content);
      }
      case 'object:folder-stats': {
        const { provider, connection } = await remote(input);
        if (!Number.isInteger(input.revision) || input.revision < 0)
          throw new Error('统计版本无效');
        return statistics.scan(
          provider,
          connection,
          input.bucket,
          input.prefix,
          input.revision,
          input.requestId,
          (progress) => mainWindow?.()?.webContents?.send('feature:progress', progress),
        );
      }
      case 'object:cancel-stats':
        statistics.cancel(input.requestId);
        return;
      case 'object:prepare-batch': {
        const { provider, connection } = await remote(input);
        const plan = await management.prepareBatch(
          provider,
          connection,
          input.bucket,
          input.objects,
          input.change,
        );
        const id = save('batch-edit', {
          ...plan,
          connectionId: connection.id,
          bucket: input.bucket,
          identity: identity(connection),
        });
        return { id, count: plan.count, size: plan.size };
      }
      case 'object:batch-edit': {
        if (input.confirmation !== '批量修改') throw new Error('请确认批量修改');
        if (batches.size >= 4) throw new Error('同时执行的批量任务过多');
        const plan = take(input.planId, 'batch-edit'),
          { provider, connection } = await remote(plan);
        if (identity(connection) !== plan.identity) throw new Error('连接目标已变化，请重新预览');
        const control = {
          cancelled: false,
          ids: new Set(),
          onProgress: (value) =>
            mainWindow?.()?.webContents?.send('feature:progress', {
              requestId: input.planId,
              kind: 'batch',
              ...value,
            }),
        };
        batches.set(input.planId, control);
        try {
          return await runBatch('edit', (report) =>
            management.executeBatch(provider, connection, plan.bucket, plan, report, control),
          );
        } finally {
          batches.delete(input.planId);
        }
      }
      case 'object:cancel-batch': {
        const control = batches.get(input.planId);
        if (!control) return;
        control.cancelled = true;
        await Promise.all([...control.ids].map((id) => taskManager.cancel(id)));
        return;
      }
      case 'object:tags': {
        const { provider, connection } = await remote(input);
        return advanced.tags(provider, connection, input.bucket, input.key, input.values);
      }
      case 'object:versions': {
        const { provider, connection } = await remote(input);
        return advanced.versions(provider, connection, input.bucket, input.key, input.cursor);
      }
      case 'object:restore-version': {
        if (input.confirmation !== '恢复') throw new Error('请输入恢复确认');
        const { provider, connection } = await remote(input);
        await advanced.restoreVersion(
          provider,
          connection,
          input.bucket,
          input.key,
          input.versionId,
        );
        return;
      }
      case 'object:download-version': {
        const { provider, connection } = await remote(input);
        advanced.versionId(input.versionId);
        const head = await provider
          .client(connection, input.bucket)
          .head(input.key, { versionId: input.versionId });
        const result = await dialog.showSaveDialog(mainWindow(), {
          title: '保存历史版本',
          defaultPath: safeFilename(input.key),
        });
        if (!result.canceled && result.filePath)
          await provider.download(
            connection,
            input.bucket,
            [
              {
                key: input.key,
                kind: 'file',
                size: Number(head.res.headers['content-length']),
                versionId: input.versionId,
              },
            ],
            result.filePath,
            emit,
          );
        return;
      }
      case 'object:restore-archive': {
        const { provider, connection } = await remote(input);
        return advanced.restoreArchive(
          provider,
          connection,
          input.bucket,
          input.key,
          input.days,
          input.tier,
        );
      }
      case 'migration:prepare': {
        if (!['copy', 'move'].includes(input.operation)) throw new Error('迁移操作无效');
        const source = await connectionFor(input.connectionId, input.bucket),
          destination = await connectionFor(
            input.destination.connectionId,
            input.destination.bucket,
          );
        if (source.id === destination.id && input.bucket === input.destination.bucket)
          throw new Error('请选择其他存储桶或连接');
        const plan = await prepareOperation(
          providerFor(source),
          source,
          input.bucket,
          input.objects,
          input.operation,
          input.target,
          { differentTarget: true, targetMaxBytes: destination.provider === 's3' ? 1024 : 1023 },
        );
        plan.destination = input.destination;
        const id = save('migration', { source, destination, plan });
        return { id, count: plan.count, size: plan.size };
      }
      case 'migration:execute': {
        const { source, destination, plan } = take(input.planId, 'migration');
        return runBatch('migration', (report) =>
          executeMigration(
            providerFor(source),
            source,
            providerFor(destination),
            destination,
            plan,
            report,
          ),
        );
      }
      case 'settings:network':
        return input.save === true ? network.save(input) : network.public();
      case 'settings:proxy-profiles': {
        if (input.action === 'save') {
          const result = await network.saveProfile(input.profile || input);
          clearClientCaches();
          return result;
        }
        if (input.action === 'delete') {
          const result = await network.deleteProfile(input.id);
          clearClientCaches();
          return result;
        }
        if (input.action === 'test') {
          return network.testProfile(input.profile || input);
        }
        return { profiles: network.listProfiles() };
      }
      case 'settings:preferences':
        return input.save === true ? notifications.save(input) : notifications.public();
      case 'settings:pick-ca': {
        const picked = await dialog.showOpenDialog(mainWindow(), {
          title: '选择 PEM CA 证书',
          properties: ['openFile'],
          filters: [{ name: 'PEM certificate', extensions: ['pem', 'crt', 'cer'] }],
        });
        if (picked.canceled || !picked.filePaths[0]) return;
        network.grant(picked.filePaths[0]);
        return { path: picked.filePaths[0] };
      }
      case 'sync:pick-root': {
        const picked = await dialog.showOpenDialog(mainWindow(), {
          title: '选择同步目录',
          properties: ['openDirectory'],
        });
        if (picked.canceled || !picked.filePaths[0]) return;
        syncProfiles.grant(picked.filePaths[0]);
        return { path: picked.filePaths[0] };
      }
      case 'sync:profiles-list':
        return syncProfiles.list();
      case 'sync:profiles-save': {
        const { connection } = await remote(input);
        return syncProfiles.save(input, connection);
      }
      case 'sync:profiles-delete':
        return syncProfiles.remove(input.id);
      case 'sync:cancel': {
        const control = syncs.get(input.planId);
        if (control) {
          control.cancelled = true;
          control.controller.abort();
          await Promise.all([...control.ids].map((id) => taskManager.cancel(id)));
        }
        return;
      }
      case 'sync:prepare': {
        let source = input;
        if (input.profileId) source = await syncProfiles.get(input.profileId);
        const { provider, connection } = await remote(source);
        let root = source.localRoot;
        if (!input.profileId && root) {
          if (!syncProfiles?.grants.has(require('node:path').resolve(root)))
            throw new Error('请通过目录选择器授权同步目录');
        }
        if (!input.profileId && !root) {
          const picked = await dialog.showOpenDialog(mainWindow(), {
            title: '选择同步目录',
            properties: ['openDirectory'],
          });
          if (picked.canceled || !picked.filePaths[0]) return;
          root = picked.filePaths[0];
          syncProfiles?.grant(root);
        }
        const plan = await prepareSync(
          provider,
          connection,
          source.bucket,
          source.prefix,
          root,
          source.direction,
          source.rules,
          source.strategy,
        );
        const id = save('sync', {
          plan,
          connectionId: connection.id,
          bucket: source.bucket,
          identity: identity(connection),
        });
        return {
          id,
          ...plan,
          items: plan.items.map(({ relative, action, size }) => ({ relative, action, size })),
        };
      }
      case 'sync:execute': {
        if (syncs.size >= 4) throw new Error('同时执行的同步过多');
        const saved = take(input.planId, 'sync'),
          { connection, provider } = await remote(saved),
          { plan } = saved;
        if (identity(connection) !== saved.identity) throw new Error('连接目标已更改，请重新比较');
        const control = {
          cancelled: false,
          ids: new Set(),
          controller: new AbortController(),
          onProgress: (value) =>
            mainWindow?.()?.webContents?.send('feature:progress', {
              requestId: input.planId,
              kind: 'sync',
              ...value,
            }),
        };
        syncs.set(input.planId, control);
        try {
          return await runBatch('sync', (report) =>
            executeSync(provider, connection, plan, report, control),
          );
        } finally {
          syncs.delete(input.planId);
        }
      }
      case 'connections:export': {
        const list = await vault.list(),
          encrypted = input.encrypted === true;
        const content = encrypted
          ? archives.encrypt(
              await Promise.all(list.map((item) => vault.get(item.id))),
              input.password,
            )
          : {
              format: 'stordock-connections',
              version: 1,
              connections: list.map(archives.configuration),
            };
        const picked = await dialog.showSaveDialog(mainWindow(), {
          title: '导出连接',
          defaultPath: encrypted
            ? 'stordock-connections.encrypted.json'
            : 'stordock-connections.json',
          filters: [{ name: 'JSON', extensions: ['json'] }],
        });
        if (!picked.canceled && picked.filePath)
          await fs.writeFile(picked.filePath, JSON.stringify(content, null, 2), { mode: 0o600 });
        return { saved: !picked.canceled };
      }
      case 'connections:inspect': {
        const picked = await dialog.showOpenDialog(mainWindow(), {
          title: '导入连接',
          properties: ['openFile'],
          filters: [{ name: 'JSON', extensions: ['json'] }],
        });
        if (picked.canceled || !picked.filePaths[0]) return;
        const file = picked.filePaths[0];
        if ((await fs.stat(file)).size > 4 * 1024 * 1024) throw new Error('连接备份不能超过 4 MB');
        let content;
        try {
          content = JSON.parse(await fs.readFile(file, 'utf8'));
        } catch {
          throw new Error('连接文件格式无效');
        }
        const result = archives.inspect(content, input.password);
        const id = save('import', result);
        return { id, encrypted: result.encrypted, connections: result.preview };
      }
      case 'connections:import': {
        const result = take(input.planId, 'import');
        if (!result.encrypted) return { drafts: result.preview };
        return serialize(async () => ({ connections: await vault.importMany(result.connections) }));
      }
      case 'updates':
        return updates(input.action);
      default:
        throw new Error('不支持的功能操作');
    }
  });
}
module.exports = { setupFeatures };
