import { t as i18nText } from '../i18n/index';
import { lazy, Suspense, useEffect, useState } from 'react';
import { storage } from '../lib/storage';
const PdfPreview = lazy(() => import('./PdfPreview'));
export function MediaContent({
  connectionId,
  bucket,
  objectKey,
  kind,
}: {
  connectionId: string;
  bucket: string;
  objectKey: string;
  kind: 'pdf' | 'audio' | 'video';
}) {
  const [url, setUrl] = useState(''),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let alive = true;
    setUrl('');
    setError('');
    void storage
      .feature<{
        url: string;
      }>('object:preview-url', {
        connectionId,
        bucket,
        key: objectKey,
      })
      .then((result) => {
        if (alive) setUrl(result.url);
      })
      .catch((error) => {
        if (alive) setError(error.message);
      });
    return () => {
      alive = false;
    };
  }, [connectionId, bucket, objectKey, revision]);
  return (
    <div className="media-preview">
      {url &&
        (kind === 'pdf' ? (
          <Suspense fallback={<p>{i18nText('正在加载 PDF 阅读器…')}</p>}>
            <PdfPreview url={url} />
          </Suspense>
        ) : kind === 'audio' ? (
          <audio
            src={url}
            controls
            preload="metadata"
            onError={() => setError('音频读取失败或预览授权已过期，请刷新预览或下载查看')}
          />
        ) : (
          <video
            src={url}
            controls
            preload="metadata"
            onError={() =>
              setError('视频读取失败、格式不受系统支持或授权已过期，请刷新预览或下载查看')
            }
          />
        ))}
      {!url && !error && <p>{i18nText('正在获取只读预览授权…')}</p>}
      {error && (
        <p role="alert" className="inline-error">
          {i18nText(error)}
        </p>
      )}
      <button className="button mini" onClick={() => setRevision((value) => value + 1)}>
        {i18nText('刷新媒体预览')}
      </button>
    </div>
  );
}
