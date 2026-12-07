import { t as i18nText } from '../i18n/index';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  CircleHelp,
  Cloud,
  Globe,
  KeyRound,
  Loader2,
  LockKeyhole,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { Modal } from './Modal';
import { ProviderIcon, detectConnectionBrand, type ProviderBrand } from './ProviderIcon';
import { storage } from '../lib/storage';
import type { Connection, ConnectionInput, ProxyProfile } from '../types';
import { KeyValueEditor } from './KeyValueEditor';
import { parseKeyValues } from '../lib/keyValues';
import { s3Presets, presetEndpoint } from '../lib/presets';
export function ConnectionDialog({
  onClose,
  onSaved,
  onManageProxyProfiles,
  connection,
  draft,
}: {
  onClose(): void;
  onSaved(connection: Connection): void;
  onManageProxyProfiles?(): void;
  connection?: Connection;
  draft?: Partial<ConnectionInput>;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [proxyProfiles, setProxyProfiles] = useState<ProxyProfile[]>([]);
  const [proxyChoice, setProxyChoice] = useState<string>(() => {
    if (draft?.proxyProfileId) return `profile:${draft.proxyProfileId}`;
    if (connection?.proxyProfileId) return `profile:${connection.proxyProfileId}`;
    if (connection?.proxy?.mode === 'direct') return 'direct';
    if (connection && !connection.proxyProfileId && !connection.proxy) return 'inherit';
    return 'direct';
  });
  const [form, setForm] = useState<ConnectionInput>({
    name: '',
    provider: 'aliyun',
    region: 'cn-hangzhou',
    endpoint: '',
    bucket: '',
    accessKeyId: '',
    accessKeySecret: '',
    stsToken: '',
    forcePathStyle: true,
    allowInsecure: false,
    remember: true,
    ...connection,
    ...draft,
    keepCredentials: !!connection,
    ...(connection
      ? {
          remember: !connection.temporary,
        }
      : {}),
  });
  useEffect(() => {
    if (!window.ossDesk) return;
    let alive = true;
    void storage
      .feature<{ profiles: ProxyProfile[] }>('settings:proxy-profiles')
      .then((res) => {
        if (alive) setProxyProfiles(res.profiles || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const [busy, setBusy] = useState<'test' | 'save' | null>(null);
  const [result, setResult] = useState<{
    error?: string;
    success?: string;
  }>({});
  const [advanced, setAdvanced] = useState(false);
  const initialBrand = connection
    ? detectConnectionBrand(connection)
    : draft?.provider === 's3'
      ? detectConnectionBrand({ provider: 's3', endpoint: draft.endpoint || '' })
      : 'aliyun';
  const [category, setCategory] = useState<'vendor' | 'custom'>(
    initialBrand === 's3' ? 'custom' : 'vendor',
  );
  const [presetId, setPresetId] = useState<string>(initialBrand === 's3' ? '' : initialBrand);
  const [presetAccount, setPresetAccount] = useState('');
  const [domainText, setDomainText] = useState(
    JSON.stringify(connection?.bucketDomains || draft?.bucketDomains || {}),
  );
  const isS3 = form.provider === 's3';
  const isHttp = /^http:/i.test(form.endpoint.trim());
  function update<K extends keyof ConnectionInput>(key: K, value: ConnectionInput[K]) {
    setForm((f) => ({
      ...f,
      [key]: value,
    }));
    setResult({});
  }
  function chooseCategory(next: 'vendor' | 'custom') {
    if (next === category) return;
    setCategory(next);
    setResult({});
    setPresetAccount('');
    if (next === 'custom') {
      setPresetId('');
      setForm((f) => ({
        ...f,
        provider: 's3',
        region: f.provider === 's3' && f.region ? f.region : 'us-east-1',
        endpoint: f.provider === 's3' ? f.endpoint : '',
        forcePathStyle: true,
        allowInsecure: false,
      }));
    } else {
      setPresetId('aliyun');
      setForm((f) => ({
        ...f,
        provider: 'aliyun',
        region: 'cn-hangzhou',
        endpoint: '',
        forcePathStyle: true,
        allowInsecure: false,
      }));
    }
  }
  function chooseVendor(id: 'aliyun' | (typeof s3Presets)[number]['id']) {
    setCategory('vendor');
    setPresetId(id);
    setPresetAccount('');
    setResult({});
    if (id === 'aliyun') {
      setForm((previous) => ({
        ...previous,
        provider: 'aliyun',
        region: previous.provider === 'aliyun' && previous.region ? previous.region : 'cn-hangzhou',
        endpoint: previous.provider === 'aliyun' ? previous.endpoint : '',
        forcePathStyle: true,
        allowInsecure: false,
      }));
      return;
    }
    const preset = s3Presets.find((item) => item.id === id);
    if (!preset) return;
    setForm((previous) => ({
      ...previous,
      provider: 's3',
      region: preset.region,
      endpoint: presetEndpoint(preset, preset.region),
      forcePathStyle: preset.path,
      allowInsecure: false,
    }));
  }
  async function execute(action: 'test' | 'save', event?: FormEvent) {
    event?.preventDefault();
    if (!formRef.current?.reportValidity()) return;
    if (isS3 && isHttp && !form.allowInsecure) {
      setResult({
        error: '此 Endpoint 使用 HTTP，请显式勾选“允许 HTTP 连接”后再继续',
      });
      return;
    }
    setBusy(action);
    setResult({});
    try {
      const isProfile = proxyChoice.startsWith('profile:');
      const input: ConnectionInput = {
        ...form,
        bucketDomains: parseKeyValues(domainText, 'domains'),
        proxyProfileId: isProfile ? proxyChoice.slice('profile:'.length) : '',
        proxy: isProfile
          ? { mode: 'inherit' }
          : proxyChoice === 'inherit'
            ? { mode: 'inherit' }
            : { mode: 'direct' },
      };
      if (action === 'test') {
        const response = await storage.testConnection(input);
        setResult({
          success: `连接成功，可访问 ${response.buckets.length} 个存储桶`,
        });
      } else onSaved(await storage.saveConnection(input));
    } catch (error) {
      setResult({
        error:
          error instanceof Error
            ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
            : '连接失败，请重试',
      });
    } finally {
      setBusy(null);
    }
  }
  return (
    <Modal
      title={connection ? i18nText('编辑存储连接') : i18nText('新建存储连接')}
      subtitle={
        connection
          ? i18nText('密钥留空保留原凭据；修改账号或服务类型后需要重新填写')
          : i18nText('选择存储类型，配置服务地址和访问凭据')
      }
      onClose={() => !busy && onClose()}
      wide
    >
      <form ref={formRef} onSubmit={(event) => execute('save', event)}>
        <div className="provider-options" role="group" aria-label={i18nText('存储类型')}>
          <button
            type="button"
            className="provider-option provider-tile"
            aria-label={i18nText('云厂商')}
            aria-pressed={category === 'vendor'}
            disabled={!!busy}
            onClick={() => chooseCategory('vendor')}
          >
            <span className="aliyun-logo">
              <Cloud size={21} />
            </span>
            <span>
              <strong>{i18nText('云厂商')}</strong>
              <small>{i18nText('主流公有云与常见对象存储')}</small>
            </span>
            <span className="provider-check">{category === 'vendor' && <Check size={12} />}</span>
          </button>
          <button
            type="button"
            className="provider-option provider-tile"
            aria-label={i18nText('自定义')}
            aria-pressed={category === 'custom'}
            disabled={!!busy}
            onClick={() => chooseCategory('custom')}
          >
            <span className="s3-logo">
              <ProviderIcon brand="s3" size={22} />
            </span>
            <span>
              <strong>{i18nText('自定义')}</strong>
              <small>{i18nText('任意自定义 S3 兼容服务')}</small>
            </span>
            <span className="provider-check">{category === 'custom' && <Check size={12} />}</span>
          </button>
        </div>
        {category === 'vendor' && (
          <div className="preset-grid" role="group" aria-label={i18nText('云厂商预设')}>
            <button
              type="button"
              className={`preset-card ${presetId === 'aliyun' ? 'is-active' : ''}`}
              disabled={!!busy}
              onClick={() => chooseVendor('aliyun')}
            >
              <span className="preset-logo brand-bg-aliyun">
                <ProviderIcon brand="aliyun" size={17} />
              </span>
              <span className="preset-label">{i18nText('阿里云 OSS')}</span>
            </button>
            {s3Presets.map((preset) => (
              <button
                type="button"
                key={preset.id}
                disabled={!!busy}
                className={`preset-card ${presetId === preset.id ? 'is-active' : ''}`}
                onClick={() => chooseVendor(preset.id)}
              >
                <span className={`preset-logo brand-bg-${preset.id}`}>
                  <ProviderIcon brand={preset.id as ProviderBrand} size={17} />
                </span>
                <span className="preset-label">{i18nText(preset.name)}</span>
              </button>
            ))}
          </div>
        )}
        {!window.ossDesk && (
          <div className="form-notice">
            <CircleHelp size={16} />
            <span>{i18nText('请使用 StorDock 桌面客户端连接真实对象存储服务。')}</span>
          </div>
        )}
        <fieldset disabled={!!busy}>
          <label className="field">
            {i18nText('连接名称')}
            <input
              required
              autoFocus
              placeholder={i18nText('例如：生产环境 · 静态资源')}
              maxLength={80}
              value={form.name}
              onChange={(e) => update('name', e.target.value)}
            />
          </label>
          {isS3 && (
            <>
              {presetId === 'r2' && (
                <label className="field">
                  R2 Account ID
                  <input
                    required
                    aria-label="R2 Account ID"
                    pattern="[a-fA-F0-9]{32}"
                    maxLength={32}
                    value={presetAccount}
                    onChange={(event) => {
                      setPresetAccount(event.target.value);
                      update('endpoint', presetEndpoint(s3Presets[1], 'auto', event.target.value));
                    }}
                  />
                </label>
              )}
              <label className="field">
                Endpoint
                <input
                  required
                  type="url"
                  spellCheck={false}
                  aria-label="Endpoint"
                  aria-describedby="s3-endpoint-help"
                  placeholder={i18nText('https://s3.example.com 或 http://127.0.0.1:9000')}
                  value={form.endpoint}
                  onChange={(e) => update('endpoint', e.target.value)}
                />
                <small className="field-help" id="s3-endpoint-help">
                  {i18nText('填写 S3 API 地址，支持端口和反向代理路径；不要填写管理控制台地址。')}
                </small>
              </label>
              <label className="field">
                {i18nText('访问方式')}
                <select
                  aria-label={i18nText('访问方式')}
                  value={form.forcePathStyle === false ? 'virtual' : 'path'}
                  onChange={(e) => update('forcePathStyle', e.target.value === 'path')}
                >
                  <option value="path">Path-style · endpoint/bucket/key</option>
                  <option value="virtual">{i18nText('虚拟主机 · bucket.endpoint/key')}</option>
                </select>
              </label>
            </>
          )}
          <div className="form-grid">
            <label className="field">
              {isS3 ? 'Region' : i18nText('地域 Region')}
              <input
                required
                list="regions"
                placeholder={isS3 ? 'us-east-1' : 'cn-hangzhou'}
                value={form.region}
                onChange={(e) => {
                  const preset = s3Presets.find((item) => item.id === presetId);
                  const previousDefault = preset
                    ? presetEndpoint(preset, form.region, presetAccount)
                    : '';
                  setForm((previous) => ({
                    ...previous,
                    region: e.target.value,
                    ...(preset && previous.endpoint === previousDefault
                      ? {
                          endpoint: presetEndpoint(preset, e.target.value, presetAccount),
                        }
                      : {}),
                  }));
                  setResult({});
                }}
              />
              <datalist id="regions">
                {(isS3
                  ? ['us-east-1', 'us-west-2', 'ap-southeast-1', 'eu-west-1', 'auto']
                  : [
                      'cn-hangzhou',
                      'cn-shanghai',
                      'cn-beijing',
                      'cn-shenzhen',
                      'cn-hongkong',
                      'ap-southeast-1',
                      'us-west-1',
                    ]
                ).map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </label>
            <label className="field">
              Bucket <span className="optional">{i18nText('可选')}</span>
              <input
                placeholder={i18nText('留空以列出可访问的存储桶')}
                value={form.bucket}
                onChange={(e) => update('bucket', e.target.value)}
              />
            </label>
          </div>
          <label className="field">
            <span>
              <KeyRound size={13} /> {isS3 ? 'Access Key ID' : 'AccessKey ID'}
            </span>
            <input
              required={!form.credentialRefreshUrl}
              autoComplete="off"
              spellCheck={false}
              placeholder={isS3 ? i18nText('输入 Access Key ID') : i18nText('输入 AccessKey ID')}
              value={form.accessKeyId}
              onChange={(e) => update('accessKeyId', e.target.value)}
            />
          </label>
          <label className="field">
            <span>
              <LockKeyhole size={13} /> {isS3 ? 'Secret Access Key' : 'AccessKey Secret'}
            </span>
            <input
              required={
                !form.credentialRefreshUrl &&
                (!connection ||
                  form.provider !== connection.provider ||
                  form.accessKeyId !== connection.accessKeyId)
              }
              autoComplete="new-password"
              type="password"
              placeholder={
                connection
                  ? i18nText('留空保留原密钥')
                  : isS3
                    ? i18nText('输入 Secret Access Key')
                    : i18nText('输入 AccessKey Secret')
              }
              value={form.accessKeySecret}
              onChange={(e) => update('accessKeySecret', e.target.value)}
            />
          </label>
          {isS3 && (
            <label className={`http-optin ${isHttp ? 'is-http' : ''}`}>
              <input
                type="checkbox"
                checked={!!form.allowInsecure}
                onChange={(e) => update('allowInsecure', e.target.checked)}
              />
              <span>
                {i18nText('允许 HTTP 连接（未加密）')}
                <small>{i18nText('仅在自建服务未启用 HTTPS 时使用')}</small>
              </span>
            </label>
          )}
          <button
            type="button"
            className="advanced-toggle"
            aria-label={advanced ? i18nText('收起高级配置') : i18nText('高级配置')}
            aria-expanded={advanced}
            onClick={() => setAdvanced((v) => !v)}
          >
            <Server size={14} />
            {advanced ? i18nText('收起高级配置') : i18nText('高级配置')}
            <span>{advanced ? '−' : '+'}</span>
          </button>
          {advanced && (
            <div className="advanced-fields">
              <div className="advanced-section-title">{i18nText('外观与访问域名')}</div>
              <div className="form-grid">
                <label className="field">
                  <span>
                    <span
                      className={`environment-dot environment-${form.color || 'default'}`}
                      aria-hidden="true"
                    />
                    {i18nText('连接环境色')}
                  </span>
                  <select
                    aria-label={i18nText('连接环境色')}
                    value={form.color || 'default'}
                    onChange={(event) => update('color', event.target.value as Connection['color'])}
                  >
                    {[
                      ['default', '默认'],
                      ['red', '红色 · 生产'],
                      ['amber', '琥珀色'],
                      ['green', '绿色 · 开发'],
                      ['blue', '蓝色'],
                      ['purple', '紫色'],
                    ].map(([value, label]) => (
                      <option key={value} value={value}>
                        {i18nText(label)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  {i18nText('CDN / 自定义访问域名')}
                  <input
                    aria-label={i18nText('自定义访问域名')}
                    type="url"
                    placeholder="https://cdn.example.com/base-path"
                    value={form.customDomain || ''}
                    onChange={(event) => update('customDomain', event.target.value)}
                  />
                </label>
              </div>
              <small className="field-help">
                {i18nText('仅用于生成访问链接；支持基础路径。Bucket 专属域名优先。')}
              </small>
              {!isS3 && (
                <label className="remember-field">
                  <input
                    type="checkbox"
                    checked={!!form.allowInsecure}
                    onChange={(event) => update('allowInsecure', event.target.checked)}
                  />
                  {i18nText('允许 HTTP 自定义域名（未加密）')}
                </label>
              )}
              <KeyValueEditor
                label="Bucket 专属域名"
                kind="domains"
                value={domainText}
                onChange={setDomainText}
                disabled={!!busy}
              />
              <div className="advanced-section-title">{i18nText('端点与临时凭据')}</div>
              {!isS3 && (
                <label className="field">
                  {i18nText('自定义 Endpoint')}
                  <input
                    type="url"
                    spellCheck={false}
                    placeholder="https://oss-cn-hangzhou.aliyuncs.com"
                    value={form.endpoint}
                    onChange={(e) => update('endpoint', e.target.value)}
                  />
                </label>
              )}
              <label className="field">
                {i18nText('临时凭据刷新 URL ')}
                <span className="optional">{i18nText('可选')}</span>
                <input
                  type="url"
                  aria-label={i18nText('临时凭据刷新 URL')}
                  placeholder="https://auth.example.com/storage-credentials"
                  value={form.credentialRefreshUrl || ''}
                  onChange={(event) => update('credentialRefreshUrl', event.target.value)}
                />
                <small className="field-help">
                  {i18nText(
                    '通过 HTTPS GET 获取临时凭据和 Expiration，到期前自动刷新。现有云端密钥不会发送到此地址。',
                  )}
                </small>
              </label>
              <label className="field">
                {i18nText('刷新服务 Bearer Token ')}
                <span className="optional">{i18nText('可选')}</span>
                <input
                  type="password"
                  autoComplete="off"
                  aria-label={i18nText('刷新服务 Bearer Token')}
                  placeholder={
                    connection
                      ? i18nText('留空保留；修改刷新地址时重新填写')
                      : i18nText('仅在主进程使用并加密保存')
                  }
                  value={form.credentialRefreshToken || ''}
                  onChange={(event) => update('credentialRefreshToken', event.target.value)}
                />
              </label>
              <label className="field">
                {isS3 ? 'Session Token' : 'STS Token'}{' '}
                <span className="optional">{i18nText('可选')}</span>
                <textarea
                  rows={2}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={
                    connection
                      ? i18nText('留空保留原 Token；填写以替换')
                      : i18nText('使用临时凭据时填写')
                  }
                  value={form.stsToken}
                  onChange={(e) => update('stsToken', e.target.value)}
                />
              </label>
              {connection && (
                <label className="remember-field">
                  <input
                    type="checkbox"
                    checked={!!form.clearStsToken}
                    onChange={(e) => update('clearStsToken', e.target.checked)}
                  />
                  {i18nText('清除已保存的 Token')}
                </label>
              )}
              <div className="advanced-section-title">{i18nText('网络代理')}</div>
              <label className="field">
                <span>
                  <Globe size={13} /> {i18nText('代理档案')}
                </span>
                <select
                  aria-label={i18nText('连接代理模式')}
                  value={proxyChoice}
                  onChange={(event) => {
                    setProxyChoice(event.target.value);
                    setResult({});
                  }}
                >
                  <option value="direct">{i18nText('不使用代理（默认直连）')}</option>
                  {proxyProfiles.map((profile) => (
                    <option key={profile.id} value={`profile:${profile.id}`}>
                      [{profile.type.toUpperCase()}] {profile.name} ({profile.host}:{profile.port})
                    </option>
                  ))}
                  {proxyChoice === 'inherit' && (
                    <option value="inherit">{i18nText('跟随全局默认网络')}</option>
                  )}
                </select>
                <div className="proxy-select-help">
                  <small className="field-help">
                    {proxyProfiles.length > 0
                      ? i18nText('修改代理档案后，所有引用该档案的连接将自动生效。')
                      : i18nText(
                          '默认直连。如需走代理，可先在「设置 → 网络设置」中创建可复用的代理档案。',
                        )}
                  </small>
                  {onManageProxyProfiles && window.ossDesk && (
                    <button type="button" className="link-button" onClick={onManageProxyProfiles}>
                      {i18nText('管理代理档案…')}
                    </button>
                  )}
                </div>
              </label>
            </div>
          )}
          <label className="remember-field">
            <input
              type="checkbox"
              checked={form.remember}
              onChange={(e) => update('remember', e.target.checked)}
            />
            <span>
              {i18nText('记住连接凭据')}
              <small>{i18nText('使用操作系统安全存储加密，仅保存在本机')}</small>
            </span>
            <ShieldCheck size={19} />
          </label>
        </fieldset>
        {result.error && (
          <div className="inline-error" role="alert">
            {result.error}
          </div>
        )}
        {result.success && (
          <div className="inline-success" role="status">
            <CheckCircle2 size={16} />
            {result.success}
          </div>
        )}
        <div className="modal-footer">
          <button
            type="button"
            className="button secondary"
            disabled={!!busy}
            onClick={() => execute('test')}
          >
            {busy === 'test' ? <Loader2 className="spin" size={15} /> : <Server size={15} />}
            {i18nText('测试连接')}
          </button>
          <div className="footer-right">
            <button type="button" className="button ghost" disabled={!!busy} onClick={onClose}>
              {i18nText('取消')}
            </button>
            <button className="button primary" disabled={!!busy}>
              {busy === 'save' ? <Loader2 size={15} className="spin" /> : <ArrowRight size={15} />}
              {i18nText('保存并连接')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
