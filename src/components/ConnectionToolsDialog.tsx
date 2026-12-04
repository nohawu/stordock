import { t as i18nText } from '../i18n/index';
import { useState } from 'react';
import { Modal } from './Modal';
import { storage } from '../lib/storage';
import type { Connection, ConnectionInput } from '../types';
type Preview = {
  id: string;
  encrypted: boolean;
  connections: Connection[];
};
export function ConnectionToolsDialog({
  onClose,
  onImported,
  onDraft,
}: {
  onClose(): void;
  onImported(): void;
  onDraft(draft: Partial<ConnectionInput>): void;
}) {
  const [password, setPassword] = useState(''),
    [encrypted, setEncrypted] = useState(false),
    [preview, setPreview] = useState<Preview>();
  const [cliPreview, setCliPreview] = useState<{
      id: string;
      profiles: {
        index: number;
        name: string;
        provider: string;
        region: string;
        endpoint: string;
        allowInsecure?: boolean;
      }[];
    }>(),
    [cliSelected, setCliSelected] = useState(new Set<number>());
  const [cliHttp, setCliHttp] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await operation();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={i18nText('连接导入与导出')}
      subtitle={i18nText('配置文件不含密钥；完整备份使用密码加密')}
      onClose={() => !busy && onClose()}
    >
      <p className="selection-note">
        {i18nText(
          '本机 CLI 导入仅在你选择文件后读取 ~/.aws/credentials、~/.aws/config 或 ~/.ossutilconfig；只预览 Profile、Region 和 Endpoint，密钥直接在主进程加密保存。',
        )}
      </p>
      <button
        className="button secondary"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            const result = await storage.feature<typeof cliPreview>('connections:detect-cli');
            setCliPreview(result);
            setCliHttp(false);
            setCliSelected(new Set(result?.profiles.map((item) => item.index)));
          })
        }
      >
        {i18nText('从本机 CLI 配置导入')}
      </button>
      {cliPreview && (
        <div className="feature-confirm">
          <strong>{i18nText('选择要导入的 Profile')}</strong>
          {cliPreview.profiles.map((item) => (
            <label className="remember-field" key={item.index}>
              <input
                type="checkbox"
                disabled={busy}
                checked={cliSelected.has(item.index)}
                onChange={(event) =>
                  setCliSelected((previous) => {
                    const next = new Set(previous);
                    event.target.checked ? next.add(item.index) : next.delete(item.index);
                    return next;
                  })
                }
              />
              <span>
                {item.name}
                <small>
                  {item.region} · {item.endpoint}
                </small>
              </span>
            </label>
          ))}
          {cliPreview.profiles.some(
            (item) => cliSelected.has(item.index) && item.allowInsecure,
          ) && (
            <label className="remember-field">
              <input
                type="checkbox"
                checked={cliHttp}
                onChange={(event) => setCliHttp(event.target.checked)}
              />
              {i18nText('明确允许导入 HTTP 服务（连接未加密）')}
            </label>
          )}
          <button
            className="button primary"
            disabled={busy || !cliSelected.size}
            onClick={() =>
              void run(async () => {
                await storage.feature('connections:import-cli', {
                  planId: cliPreview.id,
                  indices: [...cliSelected],
                  allowInsecure: cliHttp,
                });
                setCliPreview(undefined);
                setMessage('CLI 连接已加密导入，请从侧栏选择并验证权限');
                onImported();
              })
            }
          >
            {i18nText('确认导入所选 Profile')}
          </button>
        </div>
      )}
      <label className="remember-field">
        <input
          type="checkbox"
          checked={encrypted}
          onChange={(event) => setEncrypted(event.target.checked)}
        />
        {i18nText('导出带凭据的加密备份')}
      </label>
      <label className="field">
        {i18nText('备份密码（加密导出至少 12 位；导入加密文件时也在此填写）')}
        <input
          aria-label={i18nText('备份密码')}
          type="password"
          autoComplete="off"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      <div className="feature-actions">
        <button
          className="button secondary"
          disabled={busy || (encrypted && password.length < 12)}
          onClick={() =>
            void run(async () => {
              const result = await storage.feature<{
                saved: boolean;
              }>('connections:export', {
                encrypted,
                password,
              });
              if (result.saved) setMessage('连接备份已导出');
            })
          }
        >
          {i18nText('导出连接')}
        </button>
        <button
          className="button primary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const result = await storage.feature<Preview | undefined>('connections:inspect', {
                password,
              });
              setPreview(result);
              setMessage('');
            })
          }
        >
          {i18nText('选择文件预览导入')}
        </button>
      </div>
      {preview && (
        <div className="feature-confirm">
          <strong>
            {i18nText('将导入 ')}
            {preview.connections.length}
            {i18nText(' 个连接')}
          </strong>
          <p className="selection-note">
            {preview.encrypted
              ? i18nText('将使用新 ID 导入并通过本机系统安全存储加密，不替换已有连接。')
              : i18nText('配置不含密钥，选择连接后补充凭据并保存。')}
          </p>
          {preview.connections.map((item, index) => (
            <div className="archive-row" key={index}>
              <span>
                {item.name} · {item.provider === 's3' ? 'S3' : 'OSS'}
              </span>
              {!preview.encrypted && (
                <button className="button secondary" disabled={busy} onClick={() => onDraft(item)}>
                  {i18nText('填写凭据')}
                </button>
              )}
            </div>
          ))}
          {preview.encrypted && (
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await storage.feature('connections:import', {
                    planId: preview.id,
                  });
                  setPreview(undefined);
                  setPassword('');
                  setMessage('连接已导入');
                  onImported();
                })
              }
            >
              {i18nText('确认导入加密连接')}
            </button>
          )}
        </div>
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
