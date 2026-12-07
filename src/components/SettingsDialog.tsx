import { t as i18nText } from '../i18n/index';
import { useEffect, useState } from 'react';
import { Box, Globe, Info, Palette, SlidersHorizontal } from 'lucide-react';
import { Modal } from './Modal';
import { NetworkPreferences } from './NetworkPreferences';
import { UpdateControls } from './UpdateControls';
import { storage } from '../lib/storage';
import { setLocale, useLocale, type Locale } from '../i18n';

export type SettingsSection = 'general' | 'browsing' | 'network' | 'about';

export function SettingsDialog({
  initialSection = 'general',
  theme,
  onThemeChange,
  compact,
  onCompactChange,
  autoLoad,
  onAutoLoadChange,
  onClose,
}: {
  initialSection?: SettingsSection;
  theme: 'light' | 'dark' | 'system';
  onThemeChange(theme: 'light' | 'dark' | 'system'): void;
  compact: boolean;
  onCompactChange(compact: boolean): void;
  autoLoad: boolean;
  onAutoLoadChange(autoLoad: boolean): void;
  onClose(): void;
}) {
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const locale = useLocale();
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [notificationsSupported, setNotificationsSupported] = useState(false);
  const [minimizeToTray, setMinimizeToTray] = useState(false);
  const [prefBusy, setPrefBusy] = useState(false);
  const [prefError, setPrefError] = useState('');

  useEffect(() => {
    if (!window.ossDesk) return;
    let alive = true;
    void storage
      .feature<{
        notifications: boolean;
        notificationsSupported: boolean;
        minimizeToTray?: boolean;
      }>('settings:preferences')
      .then((value) => {
        if (alive) {
          setNotificationsEnabled(value.notifications);
          setNotificationsSupported(value.notificationsSupported);
          setMinimizeToTray(value.minimizeToTray === true);
        }
      })
      .catch((error) => {
        if (alive) setPrefError(error.message);
      });
    return () => {
      alive = false;
    };
  }, []);

  async function savePreference(input: {
    locale?: Locale;
    notifications?: boolean;
    minimizeToTray?: boolean;
  }) {
    setPrefBusy(true);
    setPrefError('');
    try {
      if (window.ossDesk)
        await storage.feature('settings:preferences', {
          ...input,
          save: true,
        });
      if (input.locale) setLocale(input.locale);
      if (input.notifications !== undefined) setNotificationsEnabled(input.notifications);
      if (input.minimizeToTray !== undefined) setMinimizeToTray(input.minimizeToTray);
    } catch (error) {
      setPrefError(error instanceof Error ? error.message : '偏好设置保存失败');
    } finally {
      setPrefBusy(false);
    }
  }

  const nav: { id: SettingsSection; label: string; icon: typeof Palette }[] = [
    { id: 'general', label: '外观与语言', icon: Palette },
    { id: 'browsing', label: '浏览与通知', icon: SlidersHorizontal },
    { id: 'network', label: '网络设置', icon: Globe },
    { id: 'about', label: '更新与关于', icon: Info },
  ];

  return (
    <Modal
      title={i18nText('偏好设置')}
      subtitle={i18nText('管理外观、浏览行为、网络代理与应用更新')}
      wide
      className="modal-split-dialog modal-settings"
      onClose={onClose}
    >
      <div className="dialog-split-layout">
        <nav className="dialog-side-nav" aria-label={i18nText('设置分类')}>
          {nav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={section === id ? 'active' : ''}
              onClick={() => setSection(id)}
            >
              <Icon size={14} />
              <span>{i18nText(label)}</span>
            </button>
          ))}
        </nav>
        <div className="dialog-side-content">
          {section === 'general' && (
            <>
              <div className="settings-row">
                <div>
                  <strong>{i18nText('外观主题')}</strong>
                  <small>{i18nText('选择适合你的工作环境')}</small>
                </div>
                <div className="segmented-control">
                  <button
                    className={theme === 'light' ? 'active' : ''}
                    onClick={() => onThemeChange('light')}
                  >
                    {i18nText('浅色')}
                  </button>
                  <button
                    className={theme === 'dark' ? 'active' : ''}
                    onClick={() => onThemeChange('dark')}
                  >
                    {i18nText('深色')}
                  </button>
                  <button
                    className={theme === 'system' ? 'active' : ''}
                    onClick={() => onThemeChange('system')}
                  >
                    {i18nText('跟随系统')}
                  </button>
                </div>
              </div>
              <div className="settings-row">
                <div>
                  <strong>{i18nText('界面语言')}</strong>
                  <small>{i18nText('切换立即生效并在本机保存')}</small>
                </div>
                <select
                  aria-label={i18nText('界面语言')}
                  value={locale}
                  disabled={prefBusy}
                  onChange={(event) =>
                    void savePreference({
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
                  <strong>{i18nText('紧凑列表')}</strong>
                  <small>{i18nText('在同样的空间中显示更多文件')}</small>
                </div>
                <button
                  className={`toggle ${compact ? 'on' : ''}`}
                  role="switch"
                  aria-checked={compact}
                  aria-label={i18nText('紧凑列表')}
                  onClick={() => onCompactChange(!compact)}
                >
                  <span />
                </button>
              </div>
            </>
          )}
          {section === 'browsing' && (
            <>
              <div className="settings-row">
                <div>
                  <strong>{i18nText('触底自动加载')}</strong>
                  <small>{i18nText('扫描搜索始终手动翻页，以控制请求费用')}</small>
                </div>
                <button
                  className={`toggle ${autoLoad ? 'on' : ''}`}
                  role="switch"
                  aria-label={i18nText('触底自动加载')}
                  aria-checked={autoLoad}
                  onClick={() => onAutoLoadChange(!autoLoad)}
                >
                  <span />
                </button>
              </div>
              <div className="settings-row">
                <div>
                  <strong>{i18nText('后台任务通知')}</strong>
                  <small>{i18nText('批量任务结束或失败且窗口在后台时通知')}</small>
                </div>
                <button
                  className={`toggle ${notificationsEnabled ? 'on' : ''}`}
                  role="switch"
                  aria-label={i18nText('后台任务通知')}
                  aria-checked={notificationsEnabled}
                  disabled={prefBusy || !notificationsSupported}
                  onClick={() =>
                    void savePreference({
                      notifications: !notificationsEnabled,
                    })
                  }
                >
                  <span />
                </button>
              </div>
              {window.ossDesk && (
                <div className="settings-row">
                  <div>
                    <strong>{i18nText('关闭窗口时最小化到托盘')}</strong>
                    <small>{i18nText('保持后台传输并在系统托盘驻留，右键托盘图标可退出')}</small>
                  </div>
                  <button
                    className={`toggle ${minimizeToTray ? 'on' : ''}`}
                    role="switch"
                    aria-label={i18nText('关闭窗口时最小化到托盘')}
                    aria-checked={minimizeToTray}
                    disabled={prefBusy}
                    onClick={() =>
                      void savePreference({
                        minimizeToTray: !minimizeToTray,
                      })
                    }
                  >
                    <span />
                  </button>
                </div>
              )}
            </>
          )}
          {section === 'network' && <NetworkPreferences inline />}
          {section === 'about' && (
            <>
              <UpdateControls />
              <div className="settings-about">
                <Box size={25} />
                <strong>
                  StorDock <span>1.0.0</span>
                </strong>
                <p>
                  {i18nText('一个简单、专注的对象存储工作空间。')}
                  <br />
                  {i18nText('为 Windows、macOS 和 Linux 而构建。')}
                </p>
              </div>
            </>
          )}
          {prefError && (
            <p className="inline-error" role="alert">
              {i18nText(prefError)}
            </p>
          )}
        </div>
      </div>
      <div className="modal-footer right">
        <button className="button primary" onClick={onClose}>
          {i18nText('完成')}
        </button>
      </div>
    </Modal>
  );
}
