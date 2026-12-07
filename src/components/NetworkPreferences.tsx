import { t as i18nText } from '../i18n/index';
import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Plus, RotateCcw, Trash2, Wifi } from 'lucide-react';
import { storage } from '../lib/storage';
import type { ProxyProfile, ProxyProfileType } from '../types';

type Network = {
  mode: 'system' | 'custom' | 'direct';
  proxyUrl: string;
  username: string;
  caPath: string;
  hasPassword: boolean;
  error?: string;
};

type ProfileDraft = {
  id?: string;
  name: string;
  type: ProxyProfileType;
  host: string;
  port: string;
  username: string;
  password: string;
  clearPassword: boolean;
  hasPassword: boolean;
};

function defaultPort(type: ProxyProfileType): string {
  return type === 'socks5' ? '1080' : type === 'https' ? '443' : '7890';
}

function emptyDraft(type: ProxyProfileType = 'socks5'): ProfileDraft {
  return {
    name: '',
    type,
    host: '127.0.0.1',
    port: defaultPort(type),
    username: '',
    password: '',
    clearPassword: false,
    hasPassword: false,
  };
}

function draftFromProfile(profile: ProxyProfile): ProfileDraft {
  return {
    id: profile.id,
    name: profile.name,
    type: profile.type,
    host: profile.host,
    port: String(profile.port),
    username: profile.username || '',
    password: '',
    clearPassword: false,
    hasPassword: !!profile.hasPassword,
  };
}

export function NetworkPreferences({ inline = false }: { inline?: boolean }) {
  const [profiles, setProfiles] = useState<ProxyProfile[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [profileBusy, setProfileBusy] = useState<'save' | 'delete' | 'test' | null>(null);
  const [profileError, setProfileError] = useState('');
  const [profileNotice, setProfileNotice] = useState('');

  const [value, setValue] = useState<Network>({
      mode: 'direct',
      proxyUrl: '',
      username: '',
      caPath: '',
      hasPassword: false,
    }),
    [password, setPassword] = useState(''),
    [clearPassword, setClearPassword] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');

  useEffect(() => {
    if (!window.ossDesk) return;
    let alive = true;
    void storage
      .feature<Network>('settings:network')
      .then((next) => {
        if (alive) {
          setValue(next);
          if (next.error) setError(next.error);
        }
      })
      .catch((err) => {
        if (alive) setError(err.message);
      });
    void storage
      .feature<{ profiles: ProxyProfile[] }>('settings:proxy-profiles')
      .then((res) => {
        if (!alive) return;
        const list = res.profiles || [];
        setProfiles(list);
        if (list.length > 0) {
          setSelectedId(list[0].id);
          setDraft(draftFromProfile(list[0]));
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  function selectProfile(profile: ProxyProfile) {
    setSelectedId(profile.id);
    setDraft(draftFromProfile(profile));
    setProfileError('');
    setProfileNotice('');
  }

  function startNewProfile(type: ProxyProfileType = 'socks5') {
    setSelectedId(null);
    setDraft(emptyDraft(type));
    setProfileError('');
    setProfileNotice('');
  }

  async function saveProfile() {
    if (!draft) return;
    setProfileBusy('save');
    setProfileError('');
    setProfileNotice('');
    try {
      const res = await storage.feature<{ profile: ProxyProfile; profiles: ProxyProfile[] }>(
        'settings:proxy-profiles',
        {
          action: 'save',
          profile: {
            id: draft.id,
            name: draft.name,
            type: draft.type,
            host: draft.host,
            port: Number(draft.port),
            username: draft.username,
            password: draft.password,
            clearPassword: draft.clearPassword,
            keepPassword: draft.hasPassword,
          },
        },
      );
      setProfiles(res.profiles);
      setSelectedId(res.profile.id);
      setDraft(draftFromProfile(res.profile));
      setProfileNotice('代理档案已保存，所有引用此档案的连接将自动生效。');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : '保存代理档案失败');
    } finally {
      setProfileBusy(null);
    }
  }

  async function deleteProfile() {
    if (!selectedId) {
      setDraft(profiles[0] ? draftFromProfile(profiles[0]) : null);
      setSelectedId(profiles[0]?.id || null);
      return;
    }
    setProfileBusy('delete');
    setProfileError('');
    setProfileNotice('');
    try {
      const res = await storage.feature<{ profiles: ProxyProfile[] }>('settings:proxy-profiles', {
        action: 'delete',
        id: selectedId,
      });
      setProfiles(res.profiles);
      const next = res.profiles[0];
      setSelectedId(next?.id || null);
      setDraft(next ? draftFromProfile(next) : null);
      setProfileNotice('代理档案已删除。');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : '删除代理档案失败');
    } finally {
      setProfileBusy(null);
    }
  }

  async function testProfile() {
    if (!draft) return;
    setProfileBusy('test');
    setProfileError('');
    setProfileNotice('');
    try {
      const res = await storage.feature<{ ok: boolean; latencyMs: number }>(
        'settings:proxy-profiles',
        {
          action: 'test',
          profile: {
            name: draft.name || 'test',
            type: draft.type,
            host: draft.host,
            port: Number(draft.port),
            username: draft.username,
          },
        },
      );
      setProfileNotice(i18nText('代理服务器连通正常（{0} ms）', [res.latencyMs]));
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : '代理连通测试失败');
    } finally {
      setProfileBusy(null);
    }
  }

  async function save() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const saved = await storage.feature<Network>('settings:network', {
        ...value,
        password,
        clearPassword,
        keepPassword: true,
        save: true,
      });
      setValue(saved);
      setPassword('');
      setClearPassword(false);
      setMessage('网络设置已保存，后续存储请求使用新设置。');
    } catch (err) {
      setError(err instanceof Error ? err.message : '网络设置保存失败');
    } finally {
      setBusy(false);
    }
  }

  const content = !window.ossDesk ? (
    <p className="selection-note">{i18nText('网络设置需要桌面客户端。')}</p>
  ) : (
    <>
      <section className="proxy-profiles-section">
        <div className="proxy-profiles-header">
          <strong>{i18nText('代理档案')}</strong>
          <p className="selection-note">
            {i18nText(
              '可复用的代理配置档案。一次配置，在新建或编辑连接时直接选用；此处的修改会对所有使用该档案的连接生效。',
            )}
          </p>
        </div>
        {profiles.length > 0 && (
          <div className="proxy-profile-list" role="listbox" aria-label={i18nText('代理档案列表')}>
            {profiles.map((item) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={selectedId === item.id}
                className={`proxy-profile-item ${selectedId === item.id ? 'active' : ''}`}
                onClick={() => selectProfile(item)}
              >
                <span className="proxy-type-badge">{item.type.toUpperCase()}</span>
                <span className="proxy-profile-name">{item.name}</span>
                <small className="proxy-profile-endpoint">
                  {item.host}:{item.port}
                </small>
              </button>
            ))}
          </div>
        )}
        <div className="proxy-profile-actions">
          <button
            type="button"
            className="button secondary mini"
            disabled={!!profileBusy}
            onClick={() => startNewProfile('socks5')}
          >
            <Plus size={13} />
            {i18nText('新增 SOCKS5')}
          </button>
          <button
            type="button"
            className="button secondary mini"
            disabled={!!profileBusy}
            onClick={() => startNewProfile('http')}
          >
            <Plus size={13} />
            {i18nText('新增 HTTP 代理')}
          </button>
          {(selectedId || draft) && (
            <button
              type="button"
              className="button secondary mini"
              disabled={!!profileBusy}
              onClick={() => void deleteProfile()}
            >
              <Trash2 size={13} />
              {i18nText('删除')}
            </button>
          )}
        </div>
        {draft ? (
          <div className="proxy-profile-editor">
            <div className="form-grid">
              <label className="field">
                {i18nText('档案名称')}
                <input
                  aria-label={i18nText('代理档案名称')}
                  placeholder={i18nText('例如：办公室代理 / 海外节点')}
                  maxLength={80}
                  disabled={!!profileBusy}
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </label>
              <label className="field">
                {i18nText('代理类型')}
                <select
                  aria-label={i18nText('代理档案类型')}
                  disabled={!!profileBusy}
                  value={draft.type}
                  onChange={(event) => {
                    const nextType = event.target.value as ProxyProfileType;
                    const oldDefault = defaultPort(draft.type);
                    setDraft({
                      ...draft,
                      type: nextType,
                      port: draft.port === oldDefault ? defaultPort(nextType) : draft.port,
                    });
                  }}
                >
                  <option value="socks5">SOCKS5</option>
                  <option value="http">HTTP</option>
                  <option value="https">HTTPS</option>
                </select>
              </label>
            </div>
            <div className="proxy-host-grid">
              <label className="field">
                {i18nText('代理主机')}
                <input
                  aria-label={i18nText('代理档案主机')}
                  spellCheck={false}
                  placeholder="127.0.0.1"
                  disabled={!!profileBusy}
                  value={draft.host}
                  onChange={(event) => setDraft({ ...draft, host: event.target.value })}
                />
              </label>
              <label className="field">
                {i18nText('端口')}
                <input
                  aria-label={i18nText('代理档案端口')}
                  type="number"
                  min={1}
                  max={65535}
                  disabled={!!profileBusy}
                  value={draft.port}
                  onChange={(event) => setDraft({ ...draft, port: event.target.value })}
                />
              </label>
            </div>
            <div className="form-grid">
              <label className="field">
                {i18nText('代理用户')} <span className="optional">{i18nText('可选')}</span>
                <input
                  aria-label={i18nText('代理档案用户')}
                  autoComplete="off"
                  placeholder={i18nText('可选')}
                  disabled={!!profileBusy}
                  value={draft.username}
                  onChange={(event) => setDraft({ ...draft, username: event.target.value })}
                />
              </label>
              <label className="field">
                {i18nText('代理密码')} <span className="optional">{i18nText('可选')}</span>
                <input
                  aria-label={i18nText('代理档案密码')}
                  type="password"
                  autoComplete="new-password"
                  placeholder={
                    draft.hasPassword ? i18nText('已加密保存，留空保留') : i18nText('可选')
                  }
                  disabled={!!profileBusy}
                  value={draft.password}
                  onChange={(event) => setDraft({ ...draft, password: event.target.value })}
                />
              </label>
            </div>
            {draft.hasPassword && (
              <label className="remember-field">
                <input
                  type="checkbox"
                  checked={draft.clearPassword}
                  disabled={!!profileBusy}
                  onChange={(event) => setDraft({ ...draft, clearPassword: event.target.checked })}
                />
                {i18nText('清除已保存的代理密码')}
              </label>
            )}
            <div className="proxy-editor-footer">
              <button
                type="button"
                className="button primary mini"
                disabled={!!profileBusy}
                onClick={() => void saveProfile()}
              >
                {profileBusy === 'save' ? <Loader2 size={13} className="spin" /> : null}
                {i18nText('保存档案')}
              </button>
              <button
                type="button"
                className="button secondary mini"
                disabled={!!profileBusy}
                onClick={() => {
                  const existing = selectedId ? profiles.find((p) => p.id === selectedId) : null;
                  setDraft(existing ? draftFromProfile(existing) : emptyDraft(draft.type));
                  setProfileError('');
                  setProfileNotice('');
                }}
              >
                <RotateCcw size={12} />
                {i18nText('重置')}
              </button>
              <button
                type="button"
                className="button secondary mini"
                disabled={!!profileBusy}
                onClick={() => void testProfile()}
              >
                {profileBusy === 'test' ? (
                  <Loader2 size={12} className="spin" />
                ) : (
                  <Wifi size={12} />
                )}
                {i18nText('测试')}
              </button>
            </div>
          </div>
        ) : (
          <p className="selection-note">
            {i18nText('尚未创建代理档案。点击上方「新增 SOCKS5」或「新增 HTTP 代理」即可添加。')}
          </p>
        )}
        {profileError && (
          <p className="inline-error" role="alert">
            {i18nText(profileError)}
          </p>
        )}
        {profileNotice && (
          <p className="inline-success" role="status">
            <CheckCircle2 size={13} /> {i18nText(profileNotice)}
          </p>
        )}
      </section>

      <hr className="settings-section-divider" />

      <section className="global-network-section">
        <div className="proxy-profiles-header">
          <strong>{i18nText('全局默认网络与 CA 证书')}</strong>
          <p className="selection-note">
            {i18nText('默认直接连接。新建连接默认不走代理；自定义 PEM CA 证书会作用于全部连接。')}
          </p>
        </div>
        <label className="field">
          {i18nText('代理模式')}
          <select
            aria-label={i18nText('代理模式')}
            value={value.mode}
            disabled={busy}
            onChange={(event) =>
              setValue({
                ...value,
                mode: event.target.value as Network['mode'],
              })
            }
          >
            <option value="direct">{i18nText('直接连接')}</option>
            <option value="system">{i18nText('系统代理')}</option>
            <option value="custom">{i18nText('自定义代理')}</option>
          </select>
        </label>
        {value.mode === 'custom' && (
          <>
            <label className="field">
              {i18nText('代理地址')}
              <input
                aria-label={i18nText('代理地址')}
                placeholder={i18nText('http://127.0.0.1:7890 或 socks5h://127.0.0.1:1080')}
                value={value.proxyUrl}
                disabled={busy}
                onChange={(event) =>
                  setValue({
                    ...value,
                    proxyUrl: event.target.value,
                  })
                }
              />
            </label>
            <div className="form-grid">
              <label className="field">
                {i18nText('代理账号')}
                <input
                  aria-label={i18nText('代理账号')}
                  autoComplete="off"
                  value={value.username}
                  disabled={busy}
                  onChange={(event) =>
                    setValue({
                      ...value,
                      username: event.target.value,
                    })
                  }
                />
              </label>
              <label className="field">
                {i18nText('代理密码')}
                <input
                  aria-label={i18nText('代理密码')}
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  disabled={busy}
                  placeholder={
                    value.hasPassword
                      ? i18nText('已保存；地址和账号不变时，留空保留')
                      : i18nText('可留空')
                  }
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
            </div>
            {value.hasPassword && (
              <label className="remember-field">
                <input
                  type="checkbox"
                  checked={clearPassword}
                  disabled={busy}
                  onChange={(event) => setClearPassword(event.target.checked)}
                />
                {i18nText('清除已保存的代理密码')}
              </label>
            )}
          </>
        )}
        <label className="field">
          {i18nText('自定义 PEM CA')}
          <input aria-label={i18nText('自定义 CA 路径')} readOnly value={value.caPath} />
        </label>
        <div className="feature-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={() =>
              void storage
                .feature<{ path: string } | undefined>('settings:pick-ca')
                .then((result) => {
                  if (result)
                    setValue({
                      ...value,
                      caPath: result.path,
                    });
                })
                .catch((err) => setError(err.message))
            }
          >
            {i18nText('选择 CA 证书')}
          </button>
          <button
            className="button mini"
            disabled={busy || !value.caPath}
            onClick={() =>
              setValue({
                ...value,
                caPath: '',
              })
            }
          >
            {i18nText('清除自定义 CA')}
          </button>
        </div>
        <button className="button primary" disabled={busy} onClick={() => void save()}>
          {busy ? i18nText('保存中…') : i18nText('保存网络设置')}
        </button>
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
      </section>
    </>
  );

  if (inline) return <div className="network-preferences-inline">{content}</div>;
  return (
    <details className="network-preferences">
      <summary>{i18nText('网络设置')}</summary>
      {content}
    </details>
  );
}
