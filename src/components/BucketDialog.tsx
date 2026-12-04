import { t as i18nText } from '../i18n/index';
import { useState } from 'react';
import { Modal } from './Modal';
import { storage } from '../lib/storage';
import type { Connection } from '../types';
export function BucketDialog({
  connection,
  onClose,
  onCreated,
}: {
  connection: Connection;
  onClose(): void;
  onCreated(bucket: string): void;
}) {
  const [name, setName] = useState(''),
    [acl, setAcl] = useState('private'),
    [storageClass, setStorageClass] = useState('Standard'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [plan, setPlan] = useState<{
    id: string;
    after: unknown;
  }>();
  return (
    <Modal
      title={i18nText('新建存储桶')}
      subtitle={`${connection.name} · ${connection.region}`}
      onClose={() => !busy && onClose()}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setError('');
          void (async () => {
            try {
              if (!plan)
                setPlan(
                  await storage.feature('bucket:prepare', {
                    connectionId: connection.id,
                    bucket: name,
                    kind: 'create',
                    values: {
                      acl,
                      storageClass,
                    },
                  }),
                );
              else {
                await storage.feature('bucket:execute', {
                  planId: plan.id,
                });
                onCreated(name);
                onClose();
              }
            } catch (error) {
              setPlan(undefined);
              setError(error instanceof Error ? error.message : '创建失败');
            } finally {
              setBusy(false);
            }
          })();
        }}
      >
        <label className="field">
          {i18nText('Bucket 名称')}
          <input
            aria-label={i18nText('新建 Bucket 名称')}
            required
            minLength={3}
            maxLength={63}
            value={name}
            disabled={busy || !!plan}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {connection.provider === 'aliyun' && (
          <>
            <label className="field">
              {i18nText('存储类型')}
              <select
                value={storageClass}
                disabled={busy || !!plan}
                onChange={(event) => setStorageClass(event.target.value)}
              >
                {['Standard', 'IA', 'Archive', 'ColdArchive', 'DeepColdArchive'].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label className="field">
              {i18nText('初始权限')}
              <select
                aria-label={i18nText('新建 Bucket ACL')}
                value={acl}
                disabled={busy || !!plan}
                onChange={(event) => setAcl(event.target.value)}
              >
                {['private', 'public-read', 'public-read-write'].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          </>
        )}
        <p className="selection-note">
          {i18nText(
            '在连接当前 Region 创建。名称通常全局唯一；服务商可能产生存储费用。指定单桶的连接不能创建其他桶。',
          )}
        </p>
        {acl !== 'private' && (
          <p className="inline-error">{i18nText('当前选择公共权限，请确认公开访问范围。')}</p>
        )}
        {plan && (
          <pre className="text-preview">
            {JSON.stringify(
              {
                bucket: name,
                region: connection.region,
                ...(plan.after as object),
              },
              null,
              2,
            )}
          </pre>
        )}
        {error && (
          <p role="alert" className="inline-error">
            {i18nText(error)}
          </p>
        )}
        <div className="modal-footer right">
          <button className="button secondary" type="button" disabled={busy} onClick={onClose}>
            {i18nText('取消')}
          </button>
          <button className="button primary" disabled={busy}>
            {plan ? i18nText('确认创建存储桶') : i18nText('预览创建配置')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
