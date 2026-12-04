import { t as i18nText } from '../i18n/index';
import { useState } from 'react';
import { Modal } from './Modal';
import type { ConflictPolicy, UploadItem, UploadDefaults } from '../types';
import { KeyValueEditor } from './KeyValueEditor';
import { parseKeyValues } from '../lib/keyValues';
export type UploadContext = {
  connectionId: string;
  bucket: string;
  prefix: string;
  items: UploadItem[];
};
export function UploadDialog({
  context,
  onClose,
  onStart,
  provider = 'aliyun',
}: {
  context: UploadContext;
  onClose(): void;
  onStart(policy: ConflictPolicy, defaults: UploadDefaults): void;
  provider?: 'aliyun' | 's3';
}) {
  const [policy, setPolicy] = useState<ConflictPolicy>('reject');
  const [confirmed, setConfirmed] = useState(false);
  const [storageClass, setStorageClass] = useState(''),
    [cacheControl, setCacheControl] = useState(''),
    [metadata, setMetadata] = useState('{}'),
    [acl, setAcl] = useState(''),
    [error, setError] = useState('');
  return (
    <Modal
      title={i18nText('上传到存储桶')}
      subtitle={i18nText('目标：{0}/{1}', [context.bucket, context.prefix])}
      onClose={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (policy === 'overwrite' && !confirmed) return;
          try {
            onStart(policy, {
              storageClass: storageClass || undefined,
              cacheControl: cacheControl || undefined,
              metadata: parseKeyValues(metadata, 'metadata'),
              acl: acl || undefined,
            });
          } catch (error) {
            setError(error instanceof Error ? error.message : '上传属性无效');
          }
        }}
      >
        <div className="operation-sources">
          {context.items.slice(0, 6).map((item, index) => (
            <code key={index}>{item.relativePath || item.name}</code>
          ))}
          {context.items.length > 6 && (
            <small>
              {i18nText('另有 ')}
              {context.items.length - 6}
              {i18nText(' 项')}
            </small>
          )}
        </div>
        <label className="field">
          {i18nText('同名文件处理')}
          <select
            aria-label={i18nText('同名文件处理')}
            value={policy}
            onChange={(event) => {
              setPolicy(event.target.value as ConflictPolicy);
              setConfirmed(false);
            }}
          >
            <option value="reject">{i18nText('保留原文件，同名项报告失败')}</option>
            <option value="skip">{i18nText('跳过同名文件')}</option>
            <option value="rename">{i18nText('自动重命名上传文件')}</option>
            <option value="overwrite">{i18nText('覆盖同名文件')}</option>
          </select>
        </label>
        {policy === 'overwrite' && (
          <label className="remember-field">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            {i18nText('我确认覆盖目标中的同名文件')}
          </label>
        )}
        <details className="upload-defaults">
          <summary>{i18nText('高级上传选项')}</summary>
          <label className="field">
            {i18nText('存储类型')}
            <select
              aria-label={i18nText('上传存储类型')}
              value={storageClass}
              onChange={(event) => setStorageClass(event.target.value)}
            >
              <option value="">{i18nText('服务默认')}</option>
              {(provider === 's3'
                ? [
                    'STANDARD',
                    'STANDARD_IA',
                    'ONEZONE_IA',
                    'INTELLIGENT_TIERING',
                    'GLACIER',
                    'GLACIER_IR',
                    'DEEP_ARCHIVE',
                  ]
                : ['Standard', 'IA', 'Archive', 'ColdArchive', 'DeepColdArchive']
              ).map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Cache-Control
            <input
              aria-label={i18nText('上传 Cache-Control')}
              value={cacheControl}
              onChange={(event) => setCacheControl(event.target.value)}
            />
          </label>
          <KeyValueEditor
            label="上传自定义元数据"
            value={metadata}
            onChange={setMetadata}
            kind="metadata"
          />
          <label className="field">
            {i18nText('对象 ACL')}
            <select
              aria-label={i18nText('上传对象 ACL')}
              value={acl}
              onChange={(event) => setAcl(event.target.value)}
            >
              <option value="">{i18nText('服务默认')}</option>
              <option value="private">{i18nText('私有')}</option>
              <option value="public-read">{i18nText('公共读')}</option>
              <option value="public-read-write">{i18nText('公共读写')}</option>
            </select>
          </label>
          {acl.startsWith('public') && (
            <p className="inline-error">
              {i18nText('公共权限可能使对象对所有人可读或可写，请确认所选权限。')}
            </p>
          )}
        </details>
        {error && (
          <p className="inline-error" role="alert">
            {i18nText(error)}
          </p>
        )}
        <div className="modal-footer right">
          <button type="button" className="button ghost" onClick={onClose}>
            {i18nText('取消')}
          </button>
          <button className="button primary" disabled={policy === 'overwrite' && !confirmed}>
            {i18nText('开始上传')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
