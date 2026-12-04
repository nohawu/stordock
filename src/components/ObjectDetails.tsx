import { t as i18nText } from '../i18n/index';
import { useEffect, useState } from 'react';
import { Check, Copy, Loader2, RefreshCw } from 'lucide-react';
import type { Connection, ObjectInfo, StorageObject } from '../types';
import { storage } from '../lib/storage';
import { copyText } from '../lib/clipboard';
import { objectAddress, markdownLink, htmlImage } from '../lib/addresses';
import { dateLabel, formatBytes, storageClassLabel, objectType } from '../lib/objects';
import { DEMO_ID } from '../lib/demo';

function CopyableInfo({
  label,
  value,
  onCopyError,
}: {
  label: string;
  value: string;
  onCopyError(): void;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      await copyText(value);
      setCopied(true);
    } catch {
      onCopyError();
    }
  }
  return (
    <div className="object-info-field">
      <div className="path-label">
        {i18nText(label)}
        <button
          className="icon-button"
          aria-label={i18nText('复制{0}', [i18nText(label)])}
          title={copied ? i18nText('已复制') : i18nText('复制{0}', [i18nText(label)])}
          onClick={() => void copy()}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
        </button>
      </div>
      <code className="object-path">{value}</code>
    </div>
  );
}

function QuickLinkCopy({
  object,
  address,
  uriLabel,
  onCopyError,
}: {
  object: StorageObject;
  address: ReturnType<typeof objectAddress>;
  uriLabel: string;
  onCopyError(): void;
}) {
  const isImage = objectType(object) === 'image';
  const preferredUrl = address.customUrl || address.httpUrl;
  const options: { id: string; label: string; value: string }[] = [
    ...(address.customUrl
      ? [{ id: 'custom', label: 'CDN / 自定义链接', value: address.customUrl }]
      : []),
    { id: 'http', label: 'HTTP 链接', value: address.httpUrl },
    { id: 'uri', label: uriLabel, value: address.uri },
    {
      id: 'markdown',
      label: 'Markdown 链接',
      value: markdownLink(object.name, preferredUrl, isImage),
    },
    ...(isImage
      ? [{ id: 'html', label: 'HTML 图片', value: htmlImage(object.name, preferredUrl) }]
      : []),
  ];
  const [selectedId, setSelectedId] = useState(options[0].id);
  const [copied, setCopied] = useState(false);
  const currentOption = options.find((item) => item.id === selectedId) || options[0];

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await copyText(currentOption.value);
      setCopied(true);
    } catch {
      onCopyError();
    }
  }

  return (
    <div className="object-info-field quick-link-field">
      <div className="path-label">
        <select
          className="quick-link-select"
          aria-label={i18nText('快捷链接格式')}
          value={currentOption.id}
          onChange={(event) => {
            setSelectedId(event.target.value);
            setCopied(false);
          }}
        >
          {options.map((item) => (
            <option key={item.id} value={item.id}>
              {i18nText(item.label)}
            </option>
          ))}
        </select>
        <button
          className="icon-button"
          aria-label={i18nText('复制{0}', [i18nText(currentOption.label)])}
          title={copied ? i18nText('已复制') : i18nText('复制{0}', [i18nText(currentOption.label)])}
          onClick={() => void copy()}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
        </button>
      </div>
      <code className="object-path single-line" title={currentOption.value}>
        {currentOption.value}
      </code>
    </div>
  );
}

export function ObjectDetails({
  object,
  connection,
  bucket,
  region,
  active,
  previewSize,
  onCopyError,
}: {
  object: StorageObject;
  connection?: Connection;
  bucket: string;
  region: string;
  active: boolean;
  previewSize?: number;
  onCopyError(): void;
}) {
  const [info, setInfo] = useState<ObjectInfo>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const isDemo = connection?.id === DEMO_ID;
  useEffect(() => {
    if (!active || !connection || object.kind === 'folder') return;
    let alive = true;
    setInfo(undefined);
    setError('');
    setLoading(true);
    void storage
      .objectInfo(connection.id, bucket, object.key)
      .then((result) => {
        if (alive) setInfo(result);
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : '对象信息加载失败');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [active, connection?.id, bucket, object.key, object.etag, object.lastModified, revision]);
  let address: ReturnType<typeof objectAddress> | undefined;
  if (connection && !isDemo) {
    try {
      address = objectAddress(
        {
          ...connection,
          region,
        },
        bucket,
        object.key,
      );
    } catch {
      /* Validated connection details may still be unavailable while a tab is closing. */
    }
  }
  const size = info?.size ?? previewSize ?? object.size;
  const storageClass = info?.storageClass || object.storageClass;
  const uriLabel = connection?.provider === 's3' ? 'S3 URI' : 'OSS URI';
  const details: [string, string | undefined][] = [
    ['Content-Type', info?.contentType],
    ['Cache-Control', info?.cacheControl],
    ['Content-Disposition', info?.contentDisposition],
    ['Content-Encoding', info?.contentEncoding],
    ['Content-Language', info?.contentLanguage],
    ['版本 ID', info?.versionId],
    ['解冻状态', info?.restore],
  ];
  return (
    <div className="metadata">
      <div className="section-label">{i18nText('对象信息')}</div>
      <dl>
        {object.kind === 'file' && (
          <>
            <div>
              <dt>{i18nText('文件大小')}</dt>
              <dd title={i18nText('{0} 字节', [size])}>
                {formatBytes(size)}
                {active && (
                  <small className="exact-file-size">
                    {size.toLocaleString()}
                    {i18nText(' 字节')}
                  </small>
                )}
              </dd>
            </div>
            <div>
              <dt>{i18nText('存储类型')}</dt>
              <dd>{storageClassLabel(storageClass)}</dd>
            </div>
            <div>
              <dt>{i18nText('最后修改')}</dt>
              <dd>{dateLabel(info?.lastModified || object.lastModified)}</dd>
            </div>
          </>
        )}
        <div>
          <dt>{i18nText('存储桶')}</dt>
          <dd>{bucket}</dd>
        </div>
        {(active || object.kind === 'folder') && (
          <>
            <div>
              <dt>Region</dt>
              <dd>{region}</dd>
            </div>
            {connection && (
              <div>
                <dt>{i18nText('连接')}</dt>
                <dd>
                  {connection.name} ·{' '}
                  {isDemo ? i18nText('演示') : connection.provider === 's3' ? 'S3' : 'OSS'}
                </dd>
              </div>
            )}
          </>
        )}
      </dl>
      <CopyableInfo label="对象路径" value={object.key} onCopyError={onCopyError} />
      {address && !active && object.kind === 'file' && (
        <QuickLinkCopy
          object={object}
          address={address}
          uriLabel={uriLabel}
          onCopyError={onCopyError}
        />
      )}
      {address && !active && object.kind === 'folder' && (
        <CopyableInfo label={uriLabel} value={address.uri} onCopyError={onCopyError} />
      )}
      {isDemo && active && (
        <p className="selection-note">{i18nText('本地演示空间，不提供真实 HTTP 访问地址。')}</p>
      )}
      {object.kind === 'folder' && (
        <p className="selection-note">{i18nText('双击文件夹或按 Enter 进入。')}</p>
      )}
      {active && (
        <>
          {address && (
            <>
              {object.kind === 'file' && (
                <>
                  <CopyableInfo
                    label="HTTP 链接"
                    value={address.httpUrl}
                    onCopyError={onCopyError}
                  />
                  {address.customUrl && (
                    <CopyableInfo
                      label="CDN / 自定义链接"
                      value={address.customUrl}
                      onCopyError={onCopyError}
                    />
                  )}
                  <CopyableInfo
                    label="Markdown 链接"
                    value={markdownLink(
                      object.name,
                      address.customUrl || address.httpUrl,
                      objectType(object) === 'image',
                    )}
                    onCopyError={onCopyError}
                  />
                  {objectType(object) === 'image' && (
                    <CopyableInfo
                      label="HTML 图片"
                      value={htmlImage(object.name, address.customUrl || address.httpUrl)}
                      onCopyError={onCopyError}
                    />
                  )}
                  <p className="selection-note">
                    {i18nText('未签名地址；私有对象请使用「分享文件」生成临时链接。')}
                  </p>
                </>
              )}
              <CopyableInfo label={uriLabel} value={address.uri} onCopyError={onCopyError} />
            </>
          )}
          <CopyableInfo
            label="完整对象路径"
            value={`${bucket}/${object.key}`}
            onCopyError={onCopyError}
          />
          {address && (
            <CopyableInfo label="Endpoint" value={address.endpoint} onCopyError={onCopyError} />
          )}
          {(info?.etag || object.etag) && (
            <CopyableInfo
              label="ETag"
              value={info?.etag || object.etag!}
              onCopyError={onCopyError}
            />
          )}
          {loading && (
            <div className="object-info-loading" role="status">
              <Loader2 size={13} className="spin" />
              {i18nText('正在读取对象属性…')}
            </div>
          )}
          {error && (
            <div className="object-info-error" role="alert">
              <p>{i18nText(error)}</p>
              <button
                className="button secondary"
                onClick={() => setRevision((value) => value + 1)}
              >
                <RefreshCw size={13} />
                {i18nText('重新读取属性')}
              </button>
            </div>
          )}
          {details
            .filter(([, value]) => value !== undefined)
            .map(([label, value]) => (
              <CopyableInfo key={label} label={label} value={value!} onCopyError={onCopyError} />
            ))}
          {info && Object.keys(info.metadata).length > 0 && (
            <div className="object-custom-metadata">
              <div className="section-label">{i18nText('自定义元数据')}</div>
              {Object.entries(info.metadata).map(([name, value]) => (
                <CopyableInfo key={name} label={name} value={value} onCopyError={onCopyError} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
