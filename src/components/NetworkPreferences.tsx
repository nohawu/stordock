import { t as i18nText } from '../i18n/index';
import { useEffect, useState } from 'react';
import { storage } from '../lib/storage';
type Network = {
  mode: 'system' | 'custom' | 'direct';
  proxyUrl: string;
  username: string;
  caPath: string;
  hasPassword: boolean;
  error?: string;
};
export function NetworkPreferences({ inline = false }: { inline?: boolean }) {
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
      .then((value) => {
        if (alive) {
          setValue(value);
          if (value.error) setError(value.error);
        }
      })
      .catch((error) => {
        if (alive) setError(error.message);
      });
    return () => {
      alive = false;
    };
  }, []);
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
    } catch (error) {
      setError(error instanceof Error ? error.message : '网络设置保存失败');
    } finally {
      setBusy(false);
    }
  }
  const content = !window.ossDesk ? (
    <p className="selection-note">{i18nText('网络设置需要桌面客户端。')}</p>
  ) : (
    <>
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
          <option value="system">{i18nText('系统代理')}</option>
          <option value="custom">{i18nText('自定义代理')}</option>
          <option value="direct">{i18nText('直接连接')}</option>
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
              .feature<
                | {
                    path: string;
                  }
                | undefined
              >('settings:pick-ca')
              .then((result) => {
                if (result)
                  setValue({
                    ...value,
                    caPath: result.path,
                  });
              })
              .catch((error) => setError(error.message))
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
      <p className="selection-note">
        {i18nText(
          '用于 OSS / S3、媒体读取及临时凭据刷新。自定义证书追加到系统内置信任集合，始终校验证书；代理密码通过系统安全存储加密。外部浏览器和更新服务沿用各自网络设置。',
        )}
      </p>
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
