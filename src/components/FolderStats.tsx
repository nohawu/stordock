import { t as i18nText } from '../i18n/index';
import { useEffect, useRef, useState } from 'react';
import { storage } from '../lib/storage';
import { formatBytes } from '../lib/objects';
export function FolderStats({
  connectionId,
  bucket,
  prefix,
  revision,
}: {
  connectionId: string;
  bucket: string;
  prefix: string;
  revision: number;
}) {
  const [result, setResult] = useState<{
      count: number;
      scanned: number;
      size: number;
    }>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const request = useRef('');
  useEffect(() => {
    setResult(undefined);
    setError('');
    setBusy(false);
    return () => {
      if (request.current)
        void storage
          .feature('object:cancel-stats', {
            connectionId,
            requestId: request.current,
          })
          .catch(() => {});
      request.current = '';
    };
  }, [connectionId, bucket, prefix, revision]);
  useEffect(
    () =>
      storage.onFeatureProgress?.((value) => {
        if ('scanned' in value && request.current === value.requestId) setResult(value);
      }),
    [],
  );
  async function calculate() {
    const id = crypto.randomUUID();
    request.current = id;
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const value = await storage.feature<{
        count: number;
        scanned: number;
        size: number;
      }>('object:folder-stats', {
        connectionId,
        bucket,
        prefix,
        revision,
        requestId: id,
      });
      if (request.current === id) setResult(value);
    } catch (error) {
      if (request.current === id) setError(error instanceof Error ? error.message : '统计失败');
    } finally {
      if (request.current === id) {
        request.current = '';
        setBusy(false);
      }
    }
  }
  return (
    <div className="folder-stats">
      <button className="button secondary" disabled={busy} onClick={() => void calculate()}>
        {i18nText('计算文件夹大小')}
      </button>
      {busy && (
        <button
          className="button mini"
          onClick={() => {
            const id = request.current;
            request.current = '';
            setBusy(false);
            void storage
              .feature('object:cancel-stats', {
                connectionId,
                requestId: id,
              })
              .catch(() => {});
          }}
        >
          {i18nText('取消统计')}
        </button>
      )}
      {result && (
        <p role="status">
          {busy ? i18nText('已扫描') : i18nText('统计完成')} {result.scanned}
          {i18nText(' 个对象 · ')}
          {result.count}
          {i18nText(' 个文件 ·')} {formatBytes(result.size)}
        </p>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {i18nText(error)}
        </p>
      )}
      <p className="selection-note">
        {i18nText('按需扫描，最多 100,000 个对象，可能产生列表请求费用。')}
      </p>
    </div>
  );
}
