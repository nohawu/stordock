import { t as i18nText } from '../i18n/index';
import { useEffect, useState } from 'react';
import {
  Clock,
  Globe,
  History,
  Info,
  Layers,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
} from 'lucide-react';
import { Modal } from './Modal';
import { storage } from '../lib/storage';
import { dateLabel, formatBytes, storageClassLabel } from '../lib/objects';
import type { Connection, MultipartUploadItem } from '../types';

type Plan = {
  id: string;
  before?: unknown;
  after: unknown;
  count: number;
};

type CorsRule = {
  allowedOrigins: string[];
  allowedMethods: string[];
  allowedHeaders?: string[];
  exposeHeaders?: string[];
  maxAgeSeconds?: number;
};

type RefererConfig = {
  allowEmpty: boolean;
  referers: string[];
};

const HTTP_METHODS = ['GET', 'HEAD', 'PUT', 'POST', 'DELETE'] as const;

const navItems: {
  key: string;
  label: string;
  icon: typeof Info;
  aliyunOnly?: boolean;
  danger?: boolean;
}[] = [
  { key: 'info', label: '概览', icon: Info },
  { key: 'acl', label: '读写权限', icon: Lock },
  { key: 'cors', label: 'CORS', icon: Globe },
  { key: 'versioning', label: '版本控制', icon: History },
  { key: 'lifecycle', label: '生命周期（只读）', icon: Clock },
  { key: 'referer', label: '防盗链', icon: Shield, aliyunOnly: true },
  { key: 'list-uploads', label: '未完成分片', icon: Layers },
  { key: 'delete', label: '删除存储桶', icon: Trash2, danger: true },
];

function parseJsonSafe<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export function BucketSettingsDialog({
  connection,
  bucket,
  onClose,
  onChanged,
}: {
  connection: Connection;
  bucket: string;
  onClose(): void;
  onChanged(deleted?: boolean): void;
}) {
  const [tab, setTab] = useState('info'),
    [loadedTab, setLoadedTab] = useState(''),
    [value, setValue] = useState<unknown>(),
    [draft, setDraft] = useState(''),
    [jsonMode, setJsonMode] = useState(false);
  const [uploads, setUploads] = useState<MultipartUploadItem[]>([]),
    [cursor, setCursor] = useState<Record<string, string>>(),
    [selected, setSelected] = useState(new Set<string>());
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [plan, setPlan] = useState<Plan>(),
    [confirmation, setConfirmation] = useState('');
  const input = {
    connectionId: connection.id,
    bucket,
  };
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await operation();
    } catch (error) {
      setError(error instanceof Error ? error.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }
  async function load(more = false) {
    if (tab === 'delete') {
      setValue(undefined);
      return;
    }
    const result = await storage.feature(`bucket:${tab}`, {
      ...input,
      cursor: more ? cursor : undefined,
    });
    if (tab === 'list-uploads') {
      const page = result as {
        uploads: MultipartUploadItem[];
        cursor?: Record<string, string>;
      };
      setUploads((previous) =>
        more
          ? [
              ...new Map(
                [...previous, ...page.uploads].map((item) => [item.uploadId, item]),
              ).values(),
            ]
          : page.uploads,
      );
      setCursor(page.cursor);
      if (!more) setSelected(new Set());
      setLoadedTab(tab);
    } else {
      setValue(result);
      setDraft(JSON.stringify(result, null, 2));
      setLoadedTab(tab);
    }
  }
  useEffect(() => {
    setPlan(undefined);
    setConfirmation('');
    setValue(undefined);
    setDraft('');
    setLoadedTab('');
    setJsonMode(false);
    void run(() => load());
  }, [tab]);

  async function prepare() {
    let values: unknown =
      tab === 'delete'
        ? {}
        : tab === 'list-uploads'
          ? uploads.filter((item) => selected.has(item.uploadId))
          : JSON.parse(draft);
    const result = await storage.feature<Plan>('bucket:prepare', {
      ...input,
      kind: tab === 'list-uploads' ? 'abort-uploads' : tab,
      values,
    });
    setPlan(result);
    setConfirmation('');
  }

  const editable = ['acl', 'cors', 'versioning', 'referer'].includes(tab);
  const ready = loadedTab === tab && value !== undefined;
  const parsedAcl = tab === 'acl' ? parseJsonSafe<unknown>(draft, null) : null;
  const aclValue =
    parsedAcl && typeof parsedAcl === 'object' && !Array.isArray(parsedAcl)
      ? String((parsedAcl as { acl?: unknown }).acl || 'private')
      : 'private';
  const parsedVersioning = tab === 'versioning' ? parseJsonSafe<unknown>(draft, null) : null;
  const versioningValue =
    parsedVersioning && typeof parsedVersioning === 'object' && !Array.isArray(parsedVersioning)
      ? String((parsedVersioning as { status?: unknown }).status || 'Disabled')
      : 'Disabled';
  const parsedCors = tab === 'cors' ? parseJsonSafe<unknown>(draft, []) : [];
  const corsRules: CorsRule[] = Array.isArray(parsedCors) ? (parsedCors as CorsRule[]) : [];
  const parsedReferer = tab === 'referer' ? parseJsonSafe<unknown>(draft, null) : null;
  const refererValue: RefererConfig =
    parsedReferer && typeof parsedReferer === 'object' && !Array.isArray(parsedReferer)
      ? {
          allowEmpty: Boolean((parsedReferer as Partial<RefererConfig>).allowEmpty ?? true),
          referers: Array.isArray((parsedReferer as Partial<RefererConfig>).referers)
            ? (parsedReferer as Partial<RefererConfig>).referers!.map(String)
            : [],
        }
      : { allowEmpty: true, referers: [] };

  function updateCors(next: CorsRule[]) {
    setDraft(JSON.stringify(next, null, 2));
  }

  function renderInfoOverview(raw: Record<string, unknown>) {
    const details = (raw.details || {}) as Record<string, unknown>;
    const stats = (raw.statistics || {}) as Record<string, unknown>;
    const metrics: { label: string; value: string }[] = [
      { label: '存储桶名称', value: String(raw.name || bucket) },
      { label: '地域 Region', value: String(raw.region || details.Location || connection.region) },
      ...(stats.Storage !== undefined
        ? [{ label: '存储容量', value: formatBytes(Number(stats.Storage) || 0) }]
        : []),
      ...(stats.ObjectCount !== undefined
        ? [{ label: '对象数量', value: Number(stats.ObjectCount).toLocaleString() }]
        : []),
      ...(details.StorageClass
        ? [{ label: '存储类型', value: storageClassLabel(String(details.StorageClass)) }]
        : []),
      ...(details.DataRedundancyType
        ? [{ label: '冗余类型', value: String(details.DataRedundancyType) }]
        : []),
      ...(details.CreationDate
        ? [{ label: '创建时间', value: dateLabel(String(details.CreationDate)) }]
        : []),
    ];
    return (
      <>
        <div className="bucket-kpi-grid">
          {metrics.map((metric) => (
            <div className="bucket-kpi-card" key={metric.label}>
              <small>{i18nText(metric.label)}</small>
              <strong>{metric.value}</strong>
            </div>
          ))}
        </div>
        {typeof raw.capacity === 'string' && (
          <p className="selection-note">{i18nText(raw.capacity)}</p>
        )}
        {typeof raw.statisticsError === 'string' && (
          <p className="selection-note">{i18nText(raw.statisticsError)}</p>
        )}
        <details className="raw-json-disclosure">
          <summary>{i18nText('查看原始信息（JSON）')}</summary>
          <pre className="text-preview bucket-json">{JSON.stringify(raw, null, 2)}</pre>
        </details>
      </>
    );
  }

  function renderLifecycle(raw: unknown) {
    const rules = Array.isArray(raw)
      ? (raw as Record<string, unknown>[])
      : Array.isArray((raw as Record<string, unknown>)?.rules)
        ? ((raw as Record<string, unknown>).rules as Record<string, unknown>[])
        : [];
    return (
      <>
        {rules.length > 0 ? (
          <div className="rule-cards">
            {rules.map((rule, index) => (
              <div className="rule-card" key={String(rule.id || rule.ID || index)}>
                <div className="rule-card-head">
                  <strong>{String(rule.id || rule.ID || `Rule ${index + 1}`)}</strong>
                  <span className="status-pill">
                    {String(rule.status || rule.Status || 'Enabled')}
                  </span>
                </div>
                <small>
                  {i18nText('前缀')}：
                  <code>
                    {String(
                      rule.prefix ??
                        (rule.Filter as Record<string, unknown> | undefined)?.Prefix ??
                        '*',
                    ) || '*'}
                  </code>
                </small>
              </div>
            ))}
          </div>
        ) : (
          <p className="selection-note">{i18nText('当前存储桶未配置生命周期规则。')}</p>
        )}
        <details className="raw-json-disclosure">
          <summary>{i18nText('查看原始规则（JSON）')}</summary>
          <pre className="text-preview bucket-json">{JSON.stringify(raw, null, 2)}</pre>
        </details>
      </>
    );
  }

  return (
    <Modal
      title={i18nText('存储桶设置')}
      subtitle={`${connection.name} · ${bucket}`}
      wide
      className="modal-split-dialog modal-bucket-settings"
      onClose={() => !busy && onClose()}
    >
      <div className="dialog-split-layout">
        <nav className="dialog-side-nav" aria-label={i18nText('存储桶配置导航')}>
          {navItems
            .filter((item) => !item.aliyunOnly || connection.provider === 'aliyun')
            .map(({ key, label, icon: Icon, danger }) => (
              <button
                key={key}
                type="button"
                disabled={busy}
                className={`${tab === key ? 'active' : ''} ${danger ? 'danger-nav' : ''}`.trim()}
                onClick={() => setTab(key)}
              >
                <Icon size={14} />
                <span>{i18nText(label)}</span>
              </button>
            ))}
        </nav>
        <div className="dialog-side-content">
          {!plan && (
            <>
              {tab === 'info' &&
                ready &&
                renderInfoOverview((value || {}) as Record<string, unknown>)}
              {tab === 'lifecycle' && ready && renderLifecycle(value)}
              {editable && ready && (
                <>
                  {tab === 'acl' ? (
                    <>
                      <label className="field">
                        {i18nText('桶权限')}
                        <select
                          aria-label="Bucket ACL"
                          disabled={busy}
                          value={aclValue}
                          onChange={(event) =>
                            setDraft(
                              JSON.stringify({
                                acl: event.target.value,
                              }),
                            )
                          }
                        >
                          <option value="private">{i18nText('私有')}</option>
                          <option value="public-read">{i18nText('公共读')}</option>
                          <option value="public-read-write">{i18nText('公共读写')}</option>
                        </select>
                      </label>
                      <div className="acl-cards">
                        {(
                          [
                            ['private', '私有', '仅授权账号可读写，推荐作为默认配置。'],
                            ['public-read', '公共读', '所有人可匿名读取对象，仅授权账号可写。'],
                            ['public-read-write', '公共读写', '所有人可匿名读写，存在高安全风险。'],
                          ] as const
                        ).map(([id, title, desc]) => (
                          <button
                            key={id}
                            type="button"
                            disabled={busy}
                            className={`acl-card ${aclValue === id ? 'active' : ''} ${id !== 'private' ? 'warn' : ''}`}
                            onClick={() => setDraft(JSON.stringify({ acl: id }))}
                          >
                            <strong>{i18nText(title)}</strong>
                            <small>{i18nText(desc)}</small>
                          </button>
                        ))}
                      </div>
                      {aclValue !== 'private' ? (
                        <p className="inline-error">
                          {i18nText(
                            '公共读允许任何人读取；公共读写还允许公开写入。保存将替换当前 ACL 配置，请检查预览中的原有授权。',
                          )}
                        </p>
                      ) : (
                        <p className="selection-note">
                          {i18nText('当前为私有访问，对象需要签名链接或授权凭据访问。')}
                        </p>
                      )}
                    </>
                  ) : tab === 'versioning' ? (
                    <>
                      <label className="field">
                        {i18nText('版本控制')}
                        <select
                          aria-label={i18nText('Bucket 版本控制')}
                          disabled={busy}
                          value={versioningValue}
                          onChange={(event) =>
                            setDraft(
                              JSON.stringify({
                                status: event.target.value,
                              }),
                            )
                          }
                        >
                          <option value="Disabled" disabled>
                            {i18nText('未开启')}
                          </option>
                          <option value="Enabled">{i18nText('启用')}</option>
                          <option value="Suspended">{i18nText('暂停')}</option>
                        </select>
                      </label>
                      <p className="selection-note">
                        {i18nText(
                          '启用后无法回到未开启状态，暂停不会删除已有版本，存储费用可能增加。',
                        )}
                      </p>
                    </>
                  ) : tab === 'cors' ? (
                    <>
                      <div className="section-toolbar">
                        <strong>{i18nText('CORS 跨域规则')}</strong>
                        <button
                          type="button"
                          className="button mini"
                          disabled={busy}
                          onClick={() => setJsonMode((v) => !v)}
                        >
                          {jsonMode ? i18nText('表单模式') : i18nText('JSON 源码')}
                        </button>
                      </div>
                      {jsonMode ? (
                        <label className="field">
                          {i18nText('CORS 规则（JSON 数组，空数组清除）')}
                          <textarea
                            aria-label={i18nText('Bucket 配置')}
                            rows={10}
                            value={draft}
                            disabled={busy}
                            onChange={(event) => setDraft(event.target.value)}
                          />
                        </label>
                      ) : (
                        <div className="rule-cards">
                          {!corsRules.length && (
                            <p className="selection-note">{i18nText('当前未配置 CORS 规则。')}</p>
                          )}
                          {corsRules.map((rule, index) => (
                            <div className="rule-card" key={index}>
                              <div className="rule-card-head">
                                <strong>
                                  {i18nText('规则')} #{index + 1}
                                </strong>
                                <button
                                  type="button"
                                  className="icon-button"
                                  disabled={busy}
                                  aria-label={i18nText('删除规则')}
                                  onClick={() =>
                                    updateCors(corsRules.filter((_, i) => i !== index))
                                  }
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                              <label className="field">
                                {i18nText('允许来源（每行一个，如 https://example.com 或 *）')}
                                <textarea
                                  rows={2}
                                  disabled={busy}
                                  value={(rule.allowedOrigins || []).join('\n')}
                                  onChange={(event) =>
                                    updateCors(
                                      corsRules.map((item, i) =>
                                        i === index
                                          ? {
                                              ...item,
                                              allowedOrigins: event.target.value
                                                .split(/\r?\n/)
                                                .map((s) => s.trim())
                                                .filter(Boolean),
                                            }
                                          : item,
                                      ),
                                    )
                                  }
                                />
                              </label>
                              <div className="method-checks">
                                {HTTP_METHODS.map((method) => (
                                  <label key={method}>
                                    <input
                                      type="checkbox"
                                      disabled={busy}
                                      checked={(rule.allowedMethods || []).includes(method)}
                                      onChange={(event) =>
                                        updateCors(
                                          corsRules.map((item, i) => {
                                            if (i !== index) return item;
                                            const set = new Set(item.allowedMethods || []);
                                            event.target.checked
                                              ? set.add(method)
                                              : set.delete(method);
                                            return { ...item, allowedMethods: [...set] };
                                          }),
                                        )
                                      }
                                    />
                                    {method}
                                  </label>
                                ))}
                              </div>
                              <div className="form-grid">
                                <label className="field">
                                  Allowed Headers
                                  <input
                                    disabled={busy}
                                    placeholder="*"
                                    value={(rule.allowedHeaders || []).join(', ')}
                                    onChange={(event) =>
                                      updateCors(
                                        corsRules.map((item, i) =>
                                          i === index
                                            ? {
                                                ...item,
                                                allowedHeaders: event.target.value
                                                  .split(',')
                                                  .map((s) => s.trim())
                                                  .filter(Boolean),
                                              }
                                            : item,
                                        ),
                                      )
                                    }
                                  />
                                </label>
                                <label className="field">
                                  Max-Age (s)
                                  <input
                                    type="number"
                                    min={0}
                                    disabled={busy}
                                    value={rule.maxAgeSeconds ?? 600}
                                    onChange={(event) =>
                                      updateCors(
                                        corsRules.map((item, i) =>
                                          i === index
                                            ? {
                                                ...item,
                                                maxAgeSeconds: Math.max(
                                                  0,
                                                  Number(event.target.value) || 0,
                                                ),
                                              }
                                            : item,
                                        ),
                                      )
                                    }
                                  />
                                </label>
                              </div>
                            </div>
                          ))}
                          <button
                            type="button"
                            className="button mini"
                            disabled={busy || corsRules.length >= 10}
                            onClick={() =>
                              updateCors([
                                ...corsRules,
                                {
                                  allowedOrigins: ['https://example.com'],
                                  allowedMethods: ['GET', 'HEAD'],
                                  allowedHeaders: ['*'],
                                  exposeHeaders: [],
                                  maxAgeSeconds: 600,
                                },
                              ])
                            }
                          >
                            <Plus size={13} />
                            {i18nText('添加规则')}
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="section-toolbar">
                        <strong>{i18nText('防盗链 Referer')}</strong>
                        <button
                          type="button"
                          className="button mini"
                          disabled={busy}
                          onClick={() => setJsonMode((v) => !v)}
                        >
                          {jsonMode ? i18nText('表单模式') : i18nText('JSON 源码')}
                        </button>
                      </div>
                      {jsonMode ? (
                        <label className="field">
                          {i18nText('Referer 配置（JSON）')}
                          <textarea
                            aria-label={i18nText('Bucket 配置')}
                            rows={10}
                            value={draft}
                            disabled={busy}
                            onChange={(event) => setDraft(event.target.value)}
                          />
                        </label>
                      ) : (
                        <>
                          <label className="remember-field">
                            <input
                              type="checkbox"
                              disabled={busy}
                              checked={refererValue.allowEmpty !== false}
                              onChange={(event) =>
                                setDraft(
                                  JSON.stringify(
                                    { ...refererValue, allowEmpty: event.target.checked },
                                    null,
                                    2,
                                  ),
                                )
                              }
                            />
                            {i18nText('允许空 Referer')}
                          </label>
                          <label className="field">
                            {i18nText('白名单域名（每行一个）')}
                            <textarea
                              rows={6}
                              disabled={busy}
                              placeholder="https://example.com"
                              value={(refererValue.referers || []).join('\n')}
                              onChange={(event) =>
                                setDraft(
                                  JSON.stringify(
                                    {
                                      ...refererValue,
                                      referers: event.target.value
                                        .split(/\r?\n/)
                                        .map((s) => s.trim())
                                        .filter(Boolean),
                                    },
                                    null,
                                    2,
                                  ),
                                )
                              }
                            />
                          </label>
                        </>
                      )}
                    </>
                  )}
                </>
              )}
              {tab === 'list-uploads' && (
                <>
                  <p className="selection-note">
                    {i18nText(
                      '仅清理已中断的上传。清理后无法继续原上传；本地运行或暂停任务正在使用的分片禁止选择。',
                    )}
                  </p>
                  <div className="multipart-list">
                    {uploads.map((item) => (
                      <label key={item.uploadId} className="multipart-row">
                        <input
                          type="checkbox"
                          checked={selected.has(item.uploadId)}
                          disabled={busy || item.activeLocal}
                          onChange={(event) =>
                            setSelected((previous) => {
                              const next = new Set(previous);
                              event.target.checked
                                ? next.add(item.uploadId)
                                : next.delete(item.uploadId);
                              return next;
                            })
                          }
                        />
                        <span>
                          <strong>{item.key}</strong>
                          <code>{item.uploadId}</code>
                          <small>
                            {item.initiated || i18nText('时间未返回')}{' '}
                            {item.activeLocal ? i18nText('· 本地任务使用中') : ''}
                          </small>
                        </span>
                      </label>
                    ))}
                  </div>
                  {!uploads.length && !busy && (
                    <p className="selection-note">{i18nText('没有未完成分片')}</p>
                  )}
                  {cursor && (
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() => void run(() => load(true))}
                    >
                      {i18nText('加载更多分片')}
                    </button>
                  )}
                </>
              )}
              {tab === 'delete' && (
                <p className="inline-error">
                  {i18nText(
                    '删除存储桶不可恢复。必须为空桶；服务端仍会拒绝包含历史版本或未清理数据的桶。先检查范围，再输入完整 Bucket 名称确认。',
                  )}
                </p>
              )}
              <div className="feature-actions">
                <button
                  className="button secondary"
                  disabled={busy || tab === 'delete'}
                  onClick={() => void run(() => load())}
                >
                  <RefreshCw size={14} />
                  {i18nText('刷新')}
                </button>
                {(editable || ['delete', 'list-uploads'].includes(tab)) && (
                  <button
                    className={`button ${tab === 'delete' ? 'danger-button' : 'primary'}`}
                    disabled={
                      busy ||
                      (editable && value === undefined) ||
                      (tab === 'list-uploads' && !selected.size)
                    }
                    onClick={() => void run(prepare)}
                  >
                    {i18nText('预览')}
                    {tab === 'list-uploads' ? i18nText('清理范围') : i18nText('更改')}
                  </button>
                )}
              </div>
            </>
          )}
          {plan && (
            <div className="feature-confirm">
              <strong>
                {i18nText('操作预览 · ')}
                {plan.count}
                {i18nText(' 项')}
              </strong>
              {plan.before !== undefined && (
                <>
                  <p>{i18nText('当前配置')}</p>
                  <pre className="text-preview bucket-json">
                    {JSON.stringify(plan.before, null, 2)}
                  </pre>
                </>
              )}
              <p>{i18nText('将执行的更改')}</p>
              <pre className="text-preview bucket-json">{JSON.stringify(plan.after, null, 2)}</pre>
              <p className="selection-note">
                {i18nText('执行前将再次检查连接与配置；若期间发生变化，请重新预览。')}
              </p>
              {['delete', 'list-uploads'].includes(tab) && (
                <label className="field">
                  {i18nText('输入 Bucket 名称「')}
                  {bucket}
                  {i18nText('」确认')}
                  <input
                    aria-label={i18nText('Bucket 操作确认')}
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                  />
                </label>
              )}
              <div className="feature-actions">
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => setPlan(undefined)}
                >
                  {i18nText('返回修改')}
                </button>
                <button
                  className={`button ${tab === 'delete' ? 'danger-button' : 'primary'}`}
                  disabled={
                    busy || (['delete', 'list-uploads'].includes(tab) && confirmation !== bucket)
                  }
                  onClick={() =>
                    void run(async () => {
                      const result = await storage.feature<{
                        results?: {
                          key: string;
                          error?: string;
                        }[];
                      }>('bucket:execute', {
                        planId: plan.id,
                        confirmation,
                      });
                      setPlan(undefined);
                      if (tab === 'delete') {
                        onChanged(true);
                        onClose();
                        return;
                      }
                      await load();
                      onChanged();
                      const errors = result.results?.filter((item) => item.error) || [];
                      setMessage(
                        errors.length
                          ? `清理结束，${errors.length} 项未成功：${errors[0].error}`
                          : '操作已完成',
                      );
                    })
                  }
                >
                  {i18nText('确认执行')}
                </button>
              </div>
            </div>
          )}
          {busy && (
            <p className="object-info-loading" role="status">
              <Loader2 className="spin" size={14} />
              {i18nText('正在处理…')}
            </p>
          )}
          {error && (
            <p role="alert" className="inline-error">
              {i18nText(error)}
            </p>
          )}
          {message && (
            <p role="status" className="inline-success">
              {i18nText(message)}
            </p>
          )}
        </div>
      </div>
      <div className="modal-footer right">
        <button className="button secondary" disabled={busy} onClick={onClose}>
          {i18nText('关闭')}
        </button>
      </div>
    </Modal>
  );
}
