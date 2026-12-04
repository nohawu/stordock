import { t as i18nText } from '../i18n/index';
import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { KeyValueEditor } from './KeyValueEditor';
import { parseKeyValues } from '../lib/keyValues';
import { storage } from '../lib/storage';
import { formatBytes } from '../lib/objects';
import type { Connection, OperationPlan, StorageObject } from '../types';
export function BatchEditDialog({
  connection,
  bucket,
  objects,
  onClose,
  onChanged,
}: {
  connection: Connection;
  bucket: string;
  objects: StorageObject[];
  onClose(): void;
  onChanged(): void;
}) {
  const [kind, setKind] = useState('properties'),
    [mode, setMode] = useState('merge'),
    [values, setValues] = useState('{}'),
    [cache, setCache] = useState(''),
    [contentType, setContentType] = useState(''),
    [storageClass, setStorageClass] = useState(
      connection.provider === 's3' ? 'STANDARD' : 'Standard',
    ),
    [metadataEnabled, setMetadataEnabled] = useState(false),
    [cacheEnabled, setCacheEnabled] = useState(false),
    [typeEnabled, setTypeEnabled] = useState(false),
    [plan, setPlan] = useState<OperationPlan>(),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [executing, setExecuting] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const [progress, setProgress] = useState<{
    completed: number;
    failed: number;
    cancelled: number;
    total: number;
  }>();
  useEffect(
    () =>
      storage.onFeatureProgress?.((value) => {
        if ('kind' in value && value.kind === 'batch' && value.requestId === plan?.id)
          setProgress(value);
      }),
    [plan?.id],
  );
  async function prepare() {
    setBusy(true);
    setError('');
    setMessage('');
    setProgress(undefined);
    try {
      const change =
        kind === 'tags'
          ? {
              kind,
              mode,
              values: parseKeyValues(values, 'tags'),
            }
          : kind === 'storage'
            ? {
                kind,
                storageClass,
              }
            : {
                kind,
                mode,
                patch: {
                  ...(metadataEnabled
                    ? {
                        metadata: parseKeyValues(values, 'metadata'),
                      }
                    : {}),
                  ...(cacheEnabled
                    ? {
                        cacheControl: cache,
                      }
                    : {}),
                  ...(typeEnabled
                    ? {
                        contentType,
                      }
                    : {}),
                },
              };
      setPlan(
        await storage.feature<OperationPlan>('object:prepare-batch', {
          connectionId: connection.id,
          bucket,
          objects,
          change,
        }),
      );
      setConfirmed(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : '无法预览');
    } finally {
      setBusy(false);
    }
  }
  async function execute() {
    if (!plan) return;
    setBusy(true);
    setExecuting(true);
    setError('');
    try {
      const result = await storage.feature<{
        completed: number;
        failed: number;
        cancelled: number;
        remaining: number;
      }>('object:batch-edit', {
        planId: plan.id,
        confirmation: '批量修改',
      });
      setMessage(
        `${result.completed} 项完成，${result.failed} 项失败，${result.cancelled} 项取消，${result.remaining} 项未执行。失败或取消项可在传输中心重试，已完成项不会重复执行。`,
      );
      setPlan(undefined);
      onChanged();
    } catch (error) {
      setError(error instanceof Error ? error.message : '批量修改失败');
    } finally {
      setBusy(false);
      setExecuting(false);
    }
  }
  return (
    <Modal
      title={i18nText('批量修改对象')}
      subtitle={i18nText('{0} · 已选 {1} 项（文件夹会递归展开）', [bucket, objects.length])}
      onClose={() => (!busy || executing) && onClose()}
      wide
    >
      {!plan ? (
        <>
          <label className="field">
            {i18nText('修改类型')}
            <select
              aria-label={i18nText('批量修改类型')}
              value={kind}
              disabled={busy}
              onChange={(event) => {
                setKind(event.target.value);
                setValues('{}');
              }}
            >
              <option value="properties">{i18nText('HTTP 属性与元数据')}</option>
              <option value="storage">{i18nText('存储类型')}</option>
              <option value="tags">{i18nText('标签')}</option>
            </select>
          </label>
          {kind === 'storage' ? (
            <label className="field">
              {i18nText('存储类型')}
              <select
                aria-label={i18nText('批量存储类型')}
                value={storageClass}
                onChange={(event) => setStorageClass(event.target.value)}
              >
                {(connection.provider === 's3'
                  ? [
                      'STANDARD',
                      'STANDARD_IA',
                      'ONEZONE_IA',
                      'INTELLIGENT_TIERING',
                      'GLACIER',
                      'GLACIER_IR',
                      'DEEP_ARCHIVE',
                    ]
                  : ['Standard', 'IA', 'Archive', 'ColdArchive', 'DeepColdArchive']
                ).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          ) : (
            <>
              {kind === 'properties' && (
                <>
                  <label className="remember-field">
                    <input
                      type="checkbox"
                      checked={typeEnabled}
                      onChange={(event) => setTypeEnabled(event.target.checked)}
                    />
                    {i18nText('设置 Content-Type')}
                  </label>
                  {typeEnabled && (
                    <input
                      className="batch-input"
                      aria-label={i18nText('批量 Content-Type')}
                      value={contentType}
                      onChange={(event) => setContentType(event.target.value)}
                    />
                  )}
                  <label className="remember-field">
                    <input
                      type="checkbox"
                      checked={cacheEnabled}
                      onChange={(event) => setCacheEnabled(event.target.checked)}
                    />
                    {i18nText('设置 Cache-Control（留空清除）')}
                  </label>
                  {cacheEnabled && (
                    <input
                      className="batch-input"
                      aria-label={i18nText('批量 Cache-Control')}
                      value={cache}
                      onChange={(event) => setCache(event.target.value)}
                    />
                  )}
                  <label className="remember-field">
                    <input
                      type="checkbox"
                      checked={metadataEnabled}
                      onChange={(event) => setMetadataEnabled(event.target.checked)}
                    />
                    {i18nText('设置自定义元数据')}
                  </label>
                </>
              )}
              {(kind === 'tags' || metadataEnabled) && (
                <>
                  <label className="field">
                    {i18nText('处理方式')}
                    <select
                      aria-label={i18nText('批量键值处理方式')}
                      value={mode}
                      onChange={(event) => setMode(event.target.value)}
                    >
                      <option value="merge">{i18nText('合并指定键，保留其他键')}</option>
                      <option value="replace">{i18nText('替换全部键值')}</option>
                    </select>
                  </label>
                  <KeyValueEditor
                    label={kind === 'tags' ? '标签' : '自定义元数据'}
                    value={values}
                    onChange={setValues}
                    kind={kind === 'tags' ? 'tags' : 'metadata'}
                  />
                </>
              )}
            </>
          )}
          <p className="selection-note">
            {i18nText(
              '先统计受影响文件，执行时重新检查 ETag。未选择的属性、标签和 ACL 会保留。修改存储类型可能产生请求或最低存储时长费用；归档文件可能需要先解冻。',
            )}
          </p>
          <button className="button primary" disabled={busy} onClick={() => void prepare()}>
            {busy ? i18nText('统计中…') : i18nText('预览批量修改')}
          </button>
        </>
      ) : (
        <>
          <strong>
            {i18nText('将修改 ')}
            {plan.count}
            {i18nText(' 个文件 · ')}
            {formatBytes(plan.size)}
          </strong>
          <p className="selection-note">
            {i18nText('按传输中心的并发额度逐项执行；重启后不恢复本次批量修改任务。')}
          </p>
          <label className="remember-field">
            <input
              type="checkbox"
              disabled={busy}
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            {i18nText('确认修改以上对象')}
          </label>
          {executing && progress && (
            <p role="status">
              {i18nText('已处理 ')}
              {progress.completed + progress.failed + progress.cancelled} / {progress.total}{' '}
              {i18nText('项 · ')}
              {progress.failed}
              {i18nText(' 项失败')}
            </p>
          )}
          <div className="feature-actions">
            <button className="button secondary" disabled={busy} onClick={() => setPlan(undefined)}>
              {i18nText('返回修改')}
            </button>
            <button
              className="button primary"
              disabled={!confirmed || busy}
              onClick={() => void execute()}
            >
              {executing ? i18nText('执行中…') : i18nText('确认批量修改')}
            </button>
            {executing && (
              <button
                className="button secondary"
                onClick={() =>
                  void storage
                    .feature('object:cancel-batch', {
                      planId: plan.id,
                    })
                    .catch((error) => setError(error.message))
                }
              >
                {i18nText('取消剩余修改')}
              </button>
            )}
          </div>
        </>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {i18nText(error)}
        </p>
      )}
      {message && (
        <p className="inline-success" role="status">
          {i18nText(message)}
        </p>
      )}
      <div className="modal-footer right">
        <button className="button secondary" disabled={busy && !executing} onClick={onClose}>
          {executing ? i18nText('后台执行') : i18nText('关闭')}
        </button>
      </div>
    </Modal>
  );
}
