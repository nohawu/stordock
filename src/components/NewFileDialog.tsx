import { t as i18nText } from '../i18n/index';
import { useState } from 'react';
import { Modal } from './Modal';
import { storage } from '../lib/storage';
import { folderNameError } from '../lib/objects';
export function NewFileDialog({
  connectionId,
  bucket,
  prefix,
  onClose,
  onChanged,
}: {
  connectionId: string;
  bucket: string;
  prefix: string;
  onClose(): void;
  onChanged(): void;
}) {
  const [name, setName] = useState('untitled.txt'),
    [content, setContent] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function create() {
    const invalid = folderNameError(name);
    if (invalid) {
      setError(invalid);
      return;
    }
    if (new TextEncoder().encode(content).length > 1048576) {
      setError('初始文本不能超过 1 MB');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await storage.feature('object:new-text', {
        connectionId,
        bucket,
        key: prefix + name,
        content,
      });
      onChanged();
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : '创建失败');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={i18nText('新建文本文件')}
      subtitle={`${bucket}/${prefix}`}
      onClose={() => !busy && onClose()}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <label className="field">
          {i18nText('文件名')}
          <input
            autoFocus
            aria-label={i18nText('新文件名')}
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="field">
          {i18nText('初始文本（可留空）')}
          <textarea
            aria-label={i18nText('新文件初始文本')}
            rows={8}
            value={content}
            disabled={busy}
            onChange={(event) => setContent(event.target.value)}
          />
        </label>
        <p className="selection-note">
          {i18nText('以 UTF-8 保存，遇到同名文件会停止，禁止覆盖。')}
        </p>
        {error && (
          <p className="inline-error" role="alert">
            {i18nText(error)}
          </p>
        )}
        <div className="modal-footer right">
          <button type="button" className="button secondary" disabled={busy} onClick={onClose}>
            {i18nText('取消')}
          </button>
          <button className="button primary" disabled={busy || !name.trim()}>
            {busy ? i18nText('创建中…') : i18nText('创建文件')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
