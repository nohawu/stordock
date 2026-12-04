import { t as i18nText } from '../i18n/index';
import { useEffect, useState } from 'react';
import { storage } from '../lib/storage';
import { setLocale, useLocale, type Locale } from '../i18n';
export function AppPreferences() {
  const locale = useLocale(),
    [enabled, setEnabled] = useState(true),
    [supported, setSupported] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    if (!window.ossDesk) return;
    let alive = true;
    void storage
      .feature<{
        notifications: boolean;
        notificationsSupported: boolean;
      }>('settings:preferences')
      .then((value) => {
        if (alive) {
          setEnabled(value.notifications);
          setSupported(value.notificationsSupported);
        }
      })
      .catch((error) => {
        if (alive) setError(error.message);
      });
    return () => {
      alive = false;
    };
  }, []);
  async function change(input: { locale?: Locale; notifications?: boolean }) {
    setBusy(true);
    setError('');
    try {
      if (window.ossDesk)
        await storage.feature('settings:preferences', {
          ...input,
          save: true,
        });
      if (input.locale) setLocale(input.locale);
      if (input.notifications !== undefined) setEnabled(input.notifications);
    } catch (error) {
      setError(error instanceof Error ? error.message : '偏好设置保存失败');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="settings-row">
        <div>
          <strong>{i18nText('界面语言')}</strong>
          <small>{i18nText('切换立即生效并在本机保存')}</small>
        </div>
        <select
          aria-label={i18nText('界面语言')}
          value={locale}
          disabled={busy}
          onChange={(event) =>
            void change({
              locale: event.target.value as Locale,
            })
          }
        >
          <option value="zh-CN">{i18nText('简体中文')}</option>
          <option value="en-US">English</option>
        </select>
      </div>
      <div className="settings-row">
        <div>
          <strong>{i18nText('后台任务通知')}</strong>
          <small>{i18nText('批量任务结束或失败且窗口在后台时通知')}</small>
        </div>
        <button
          className={`toggle ${enabled ? 'on' : ''}`}
          role="switch"
          aria-label={i18nText('后台任务通知')}
          aria-checked={enabled}
          disabled={busy || !supported}
          onClick={() =>
            void change({
              notifications: !enabled,
            })
          }
        >
          <span />
        </button>
      </div>
      {error && (
        <p className="inline-error" role="alert">
          {i18nText(error)}
        </p>
      )}
    </>
  );
}
