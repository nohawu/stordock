import { t as i18nText } from '../i18n/index';
import { useState } from 'react';
import { Modal } from './Modal';
import { storage } from '../lib/storage';
export function TextEditor({
  connectionId,
  bucket,
  objectKey,
  etag,
  content,
  onClose,
  onSaved,
}: {
  connectionId: string;
  bucket: string;
  objectKey: string;
  etag: string;
  content: string;
  onClose(): void;
  onSaved(): void;
}) {
  const [draft, setDraft] = useState(content),
    [plan, setPlan] = useState<{
      id: string;
      beforeSize: number;
      afterSize: number;
    }>(),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function execute() {
    setBusy(true);
    setError('');
    try {
      if (!plan) {
        setPlan(
          await storage.feature('object:prepare-text', {
            connectionId,
            bucket,
            key: objectKey,
            etag,
            content: draft,
          }),
        );
        setConfirmed(false);
      } else {
        await storage.feature('object:save-text', {
          planId: plan.id,
          confirmation: '保存',
        });
        onSaved();
        onClose();
      }
    } catch (error) {
      setPlan(undefined);
      setError(error instanceof Error ? error.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={i18nText('在线编辑文本')}
      subtitle={`${bucket}/${objectKey}`}
      wide
      onClose={() => !busy && onClose()}
    >
      {!plan ? (
        <label className="field">
          {i18nText('UTF-8 文本（最多 1 MB）')}
          <textarea
            className="text-editor-input"
            aria-label={i18nText('在线文本内容')}
            rows={18}
            value={draft}
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
      ) : (
        <>
          <p>
            {i18nText('原内容 ')}
            {plan.beforeSize}
            {i18nText(' 字节 → 新内容 ')}
            {plan.afterSize}
            {i18nText(' 字节')}
          </p>
          <details>
            <summary>{i18nText('查看原内容')}</summary>
            <pre className="text-preview">{content}</pre>
          </details>
          <p>{i18nText('将保存的内容')}</p>
          <pre className="text-preview editor-confirm">{draft}</pre>
          <label className="remember-field">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            {i18nText('确认替换当前内容；版本控制桶可能创建新版本')}
          </label>
        </>
      )}
      <p className="selection-note">
        {i18nText(
          '保存会保留 HTTP 属性、自定义元数据、标签与可保留的权限，需要相关读取授权。保存时校验原始 ETag，远端变化会阻止覆盖。OSS 的检查与写入不是原子操作；请避免同时编辑同一对象。',
        )}
      </p>
      {error && (
        <p role="alert" className="inline-error">
          {i18nText(error)}
        </p>
      )}
      <div className="modal-footer right">
        <button
          className="button secondary"
          disabled={busy}
          onClick={() => (plan ? setPlan(undefined) : onClose())}
        >
          {plan ? i18nText('返回编辑') : i18nText('取消')}
        </button>
        <button
          className="button primary"
          disabled={
            busy ||
            (plan
              ? !confirmed
              : draft === content || new TextEncoder().encode(draft).length > 1024 * 1024)
          }
          onClick={() => void execute()}
        >
          {plan ? i18nText('确认保存文本') : i18nText('预览修改')}
        </button>
      </div>
    </Modal>
  );
}
