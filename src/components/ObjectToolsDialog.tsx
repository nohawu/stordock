import { t as i18nText } from '../i18n/index';
import { useEffect, useState } from 'react';
import { Loader2, Download, RotateCcw } from 'lucide-react';
import { Modal } from './Modal';
import { storage } from '../lib/storage';
import { formatBytes, dateLabel } from '../lib/objects';
import type { Connection, ObjectInfo, StorageObject } from '../types';
import { KeyValueEditor } from './KeyValueEditor';
import { parseKeyValues } from '../lib/keyValues';
import { storageClassLabel } from '../lib/objects';
type Version = {
  versionId: string;
  size?: number;
  lastModified: string;
  isLatest?: boolean;
  deleted?: boolean;
};
export function ObjectToolsDialog({
  connection,
  bucket,
  object,
  onClose,
  onChanged,
}: {
  connection: Connection;
  bucket: string;
  object: StorageObject;
  onClose(): void;
  onChanged(): void;
}) {
  const [tab, setTab] = useState('properties'),
    [info, setInfo] = useState<ObjectInfo>(),
    [metadata, setMetadata] = useState('{}');
  const [tagText, setTagText] = useState('{}'),
    [versions, setVersions] = useState<Version[]>([]),
    [cursor, setCursor] = useState<Record<string, string>>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const [selected, setSelected] = useState<Version>(),
    [confirmation, setConfirmation] = useState(''),
    [days, setDays] = useState(2),
    [tier, setTier] = useState('Standard');
  const input = {
    connectionId: connection.id,
    bucket,
    key: object.key,
  };
  const [aclInfo, setAclInfo] = useState<{
      acl: string;
      etag: string;
      grants?: unknown;
    }>(),
    [aclDraft, setAclDraft] = useState('private'),
    [aclPlan, setAclPlan] = useState<{
      id: string;
      before: unknown;
      after: unknown;
    }>(),
    [aclConfirmed, setAclConfirmed] = useState(false);
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await operation();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }
  async function loadProperties() {
    const value = await storage.objectInfo(connection.id, bucket, object.key);
    setInfo({
      ...value,
      storageClass:
        connection.provider === 's3'
          ? (value.storageClass || object.storageClass).replace(/^Standard$/, 'STANDARD')
          : value.storageClass || object.storageClass,
    });
    setMetadata(JSON.stringify(value.metadata, null, 2));
  }
  async function loadVersions(more = false) {
    const result = await storage.feature<{
      versions: Version[];
      cursor?: Record<string, string>;
    }>('object:versions', {
      ...input,
      cursor: more ? cursor : undefined,
    });
    setVersions((previous) => (more ? [...previous, ...result.versions] : result.versions));
    setCursor(result.cursor);
  }
  useEffect(() => {
    void run(async () => {
      if (tab === 'properties' || tab === 'archive') await loadProperties();
      if (tab === 'tags')
        setTagText(JSON.stringify(await storage.feature('object:tags', input), null, 2));
      if (tab === 'versions') await loadVersions();
      if (tab === 'permissions') {
        const result = await storage.feature<{
          acl: string;
          etag: string;
        }>('object:acl', input);
        setAclInfo(result);
        setAclDraft(result.acl);
        setAclPlan(undefined);
        setAclConfirmed(false);
      }
    });
  }, [tab]);
  const classes =
    connection.provider === 's3'
      ? [
          'STANDARD',
          'STANDARD_IA',
          'ONEZONE_IA',
          'INTELLIGENT_TIERING',
          'GLACIER',
          'DEEP_ARCHIVE',
          'GLACIER_IR',
        ]
      : ['Standard', 'IA', 'Archive', 'ColdArchive', 'DeepColdArchive'];
  return (
    <Modal
      title={i18nText('管理对象')}
      subtitle={`${bucket}/${object.key}`}
      onClose={() => !busy && onClose()}
      wide
    >
      <div className="filter-tabs feature-tabs">
        {[
          ['properties', '属性'],
          ['tags', '标签'],
          ['versions', '历史版本'],
          ['archive', '归档解冻'],
          ...(connection.id !== 'demo-studio' ? [['permissions', '权限']] : []),
        ].map(([value, label]) => (
          <button
            key={value}
            disabled={busy}
            className={tab === value ? 'active' : ''}
            onClick={() => {
              setSelected(undefined);
              setTab(value);
            }}
          >
            {i18nText(label)}
          </button>
        ))}
      </div>
      {tab === 'properties' && info && (
        <>
          {(
            [
              'contentType',
              'cacheControl',
              'contentDisposition',
              'contentEncoding',
              'contentLanguage',
              'expires',
            ] as const
          ).map((field) => (
            <label className="field" key={field}>
              {
                {
                  contentType: 'Content-Type',
                  cacheControl: 'Cache-Control',
                  contentDisposition: 'Content-Disposition',
                  contentEncoding: 'Content-Encoding',
                  contentLanguage: 'Content-Language',
                  expires: 'Expires',
                }[field]
              }
              <input
                aria-label={field}
                value={info[field] || ''}
                disabled={busy}
                list={
                  field === 'contentType'
                    ? 'content-type-presets'
                    : field === 'cacheControl'
                      ? 'cache-control-presets'
                      : undefined
                }
                onChange={(event) =>
                  setInfo({
                    ...info,
                    [field]: event.target.value,
                  })
                }
              />
            </label>
          ))}
          <label className="field">
            {i18nText('存储类型')}
            <select
              aria-label={i18nText('存储类型')}
              disabled={busy}
              value={info.storageClass}
              onChange={(event) =>
                setInfo({
                  ...info,
                  storageClass: event.target.value,
                })
              }
            >
              {classes.map((value) => (
                <option key={value} value={value}>
                  {storageClassLabel(value)}
                </option>
              ))}
            </select>
          </label>
          <datalist id="content-type-presets">
            {[
              'application/json; charset=utf-8',
              'text/plain; charset=utf-8',
              'text/html; charset=utf-8',
              'image/png',
              'image/jpeg',
              'application/octet-stream',
            ].map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          <datalist id="cache-control-presets">
            {[
              'public, max-age=31536000, immutable',
              'no-cache',
              'no-store',
              'public, max-age=3600',
            ].map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          <KeyValueEditor
            label="自定义元数据"
            kind="metadata"
            value={metadata}
            onChange={setMetadata}
            disabled={busy}
          />
          <p className="selection-note">
            {i18nText(
              '通过服务端复制修改属性，版本控制桶会产生新版本。保存前校验 ETag；原有对象内容保持不变。',
            )}
          </p>
          <button
            className="button primary"
            disabled={busy || !info.etag}
            onClick={() =>
              void run(async () => {
                await storage.feature('object:edit', {
                  ...input,
                  patch: {
                    ...info,
                    metadata: parseKeyValues(metadata, 'metadata'),
                  },
                });
                await loadProperties();
                onChanged();
                setMessage('对象属性已保存');
              })
            }
          >
            {i18nText('保存属性')}
          </button>
        </>
      )}
      {tab === 'tags' && (
        <>
          <KeyValueEditor
            label="对象标签"
            kind="tags"
            value={tagText}
            onChange={setTagText}
            disabled={busy}
          />
          <p className="selection-note">
            {i18nText('保存会替换对象标签；空对象清除全部标签。需要服务端标签读取和写入权限。')}
          </p>
          <button
            className="button primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await storage.feature('object:tags', {
                  ...input,
                  values: parseKeyValues(tagText, 'tags'),
                });
                setMessage('对象标签已保存');
                onChanged();
              })
            }
          >
            {i18nText('保存标签')}
          </button>
        </>
      )}
      {tab === 'versions' && (
        <>
          <div className="version-list">
            {!busy && !versions.length && (
              <p className="selection-note">
                {i18nText('没有可显示的历史版本，或该桶未开启版本控制。')}
              </p>
            )}
            {versions.map((version) => (
              <div className="version-row" key={`${version.versionId}/${version.deleted}`}>
                <code title={version.versionId}>{version.versionId}</code>
                <small>
                  {dateLabel(version.lastModified)} ·{' '}
                  {version.deleted ? i18nText('删除标记') : formatBytes(version.size || 0)}
                  {version.isLatest ? i18nText(' · 当前版本') : ''}
                </small>
                {!version.deleted && (
                  <div className="feature-actions">
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await storage.feature('object:download-version', {
                            ...input,
                            versionId: version.versionId,
                          });
                          setMessage('历史版本下载已处理，请查看传输中心');
                        })
                      }
                    >
                      <Download size={13} />
                      {i18nText('下载此版本')}
                    </button>
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() => {
                        setSelected(version);
                        setConfirmation('');
                      }}
                    >
                      <RotateCcw size={13} />
                      {i18nText('恢复此版本')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          {cursor && (
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => void run(() => loadVersions(true))}
            >
              {i18nText('加载更多版本')}
            </button>
          )}
          {selected && (
            <div className="feature-confirm">
              <p>
                {i18nText('将版本 ')}
                {selected.versionId}
                {i18nText(' 复制为当前对象，替换当前内容。历史版本保留。')}
              </p>
              <label className="field">
                {i18nText('输入「恢复」确认')}
                <input
                  aria-label={i18nText('恢复确认')}
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                />
              </label>
              <button
                className="button primary"
                disabled={busy || confirmation !== '恢复'}
                onClick={() =>
                  void run(async () => {
                    await storage.feature('object:restore-version', {
                      ...input,
                      versionId: selected.versionId,
                      confirmation,
                    });
                    setSelected(undefined);
                    await loadVersions();
                    onChanged();
                    setMessage('已恢复为当前版本');
                  })
                }
              >
                {i18nText('确认恢复版本')}
              </button>
            </div>
          )}
        </>
      )}
      {tab === 'archive' && (
        <>
          <p className="selection-note">
            {i18nText('当前存储类型：')}
            {storageClassLabel(info?.storageClass || object.storageClass)}
            {i18nText('。解冻状态：')}
            {info?.restore || i18nText('未返回解冻状态')}。
          </p>
          <label className="field">
            {i18nText('解冻保留天数')}
            <input
              aria-label={i18nText('解冻保留天数')}
              type="number"
              min={1}
              max={30}
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
            />
          </label>
          <label className="field">
            {i18nText('解冻优先级')}
            <select value={tier} onChange={(event) => setTier(event.target.value)}>
              <option value="Standard">{i18nText('标准')}</option>
              <option value="Bulk">{i18nText('批量')}</option>
              <option value="Expedited">{i18nText('加急')}</option>
            </select>
          </label>
          <p className="selection-note">
            {i18nText(
              '解冻会产生服务商相关费用；支持的优先级和完成时间取决于存储类型。提交后可刷新状态。',
            )}
          </p>
          <div className="feature-actions">
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await storage.feature('object:restore-archive', {
                    ...input,
                    days,
                    tier,
                  });
                  await loadProperties();
                  setMessage('解冻请求已提交，请稍后刷新状态');
                  onChanged();
                })
              }
            >
              {i18nText('提交解冻请求')}
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => void run(loadProperties)}
            >
              {i18nText('刷新状态')}
            </button>
          </div>
        </>
      )}
      {tab === 'permissions' && aclInfo && (
        <>
          <p className="selection-note">
            {i18nText('当前权限：')}
            {aclInfo.acl}
            {i18nText('。设置会替换当前对象授权；部分 S3 服务已禁用 ACL，会返回明确错误。')}
          </p>
          <label className="field">
            {i18nText('对象 ACL')}
            <select
              aria-label={i18nText('对象 ACL')}
              disabled={busy || !!aclPlan}
              value={aclDraft}
              onChange={(event) => setAclDraft(event.target.value)}
            >
              {[
                ...(connection.provider === 'aliyun' ? ['default'] : []),
                'private',
                'public-read',
                'public-read-write',
              ].map((value) => (
                <option key={value} value={value}>
                  {value === 'default'
                    ? i18nText('继承 Bucket')
                    : value === 'private'
                      ? i18nText('私有')
                      : value === 'public-read'
                        ? i18nText('公共读')
                        : i18nText('公共读写')}
                </option>
              ))}
            </select>
          </label>
          {aclDraft.startsWith('public') && (
            <p className="inline-error">
              {i18nText('公共读会公开对象；公共读写还允许公开写入，请谨慎确认。')}
            </p>
          )}
          {aclPlan ? (
            <>
              <pre className="text-preview">
                {JSON.stringify(
                  {
                    before: aclPlan.before,
                    after: aclPlan.after,
                  },
                  null,
                  2,
                )}
              </pre>
              <label className="remember-field">
                <input
                  type="checkbox"
                  checked={aclConfirmed}
                  onChange={(event) => setAclConfirmed(event.target.checked)}
                />
                {i18nText('确认修改对象权限')}
              </label>
              <button
                className="button secondary"
                disabled={busy}
                onClick={() => {
                  setAclPlan(undefined);
                  setAclConfirmed(false);
                }}
              >
                {i18nText('返回修改')}
              </button>
              <button
                className="button primary"
                disabled={busy || !aclConfirmed}
                onClick={() =>
                  void run(async () => {
                    const result = await storage.feature<typeof aclInfo>('object:save-acl', {
                      planId: aclPlan.id,
                      confirmation: '修改权限',
                    });
                    setAclInfo(result);
                    setAclPlan(undefined);
                    onChanged();
                    setMessage('对象权限已保存');
                  })
                }
              >
                {i18nText('确认保存权限')}
              </button>
            </>
          ) : (
            <button
              className="button primary"
              disabled={busy || aclDraft === aclInfo.acl}
              onClick={() =>
                void run(async () =>
                  setAclPlan(
                    await storage.feature('object:prepare-acl', {
                      ...input,
                      acl: aclDraft,
                      etag: aclInfo.etag,
                    }),
                  ),
                )
              }
            >
              {i18nText('预览权限修改')}
            </button>
          )}
        </>
      )}
      {busy && (
        <p className="object-info-loading">
          <Loader2 size={14} className="spin" />
          {i18nText('正在处理…')}
        </p>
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
        <button className="button secondary" disabled={busy} onClick={onClose}>
          {i18nText('关闭')}
        </button>
      </div>
    </Modal>
  );
}
