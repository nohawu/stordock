import { t as i18nText } from '../i18n/index';
import { useState } from 'react';
import { Copy, Link, Loader2 } from 'lucide-react';
import { Modal } from './Modal';
import { storage } from '../lib/storage';
import { copyText } from '../lib/clipboard';
import { ShareQr } from './ShareQr';
export type ShareContext = {
  connectionId: string;
  bucket: string;
  objectKey: string;
};
export function ShareDialog({
  connectionId,
  bucket,
  objectKey,
  onClose,
}: ShareContext & {
  onClose(): void;
}) {
  const [expires, setExpires] = useState(3600);
  const [result, setResult] = useState<{
    url: string;
    expiresAt: number;
    headers?: Record<string, string>;
    method?: string;
  }>();
  const [method, setMethod] = useState<'GET' | 'PUT'>('GET'),
    [customCount, setCustomCount] = useState(1),
    [customUnit, setCustomUnit] = useState(3600),
    [download, setDownload] = useState(false),
    [filename, setFilename] = useState(objectKey.split('/').pop() || 'download'),
    [targetKey, setTargetKey] = useState(
      objectKey.slice(0, objectKey.lastIndexOf('/') + 1) + 'upload-' + objectKey.split('/').pop(),
    ),
    [contentType, setContentType] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  async function generate() {
    setBusy(true);
    setError('');
    setResult(undefined);
    setCopied(false);
    try {
      const seconds = expires || customCount * customUnit;
      if (!Number.isInteger(seconds) || seconds < 60 || seconds > 604800)
        throw new Error('有效期应为 1 分钟至 7 天');
      setResult(
        await storage.feature(method === 'GET' ? 'object:signed-url' : 'object:signed-put-url', {
          connectionId,
          bucket,
          key: method === 'GET' ? objectKey : targetKey,
          expires: seconds,
          download: method === 'GET' && download,
          filename,
          contentType: method === 'PUT' ? contentType : undefined,
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : '生成链接失败');
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await copyText(result!.url);
      setCopied(true);
      setError('');
    } catch {
      setError('复制失败，请手动选择并复制链接');
    }
  }
  return (
    <Modal title={i18nText('分享文件')} subtitle={`${bucket} · ${objectKey}`} onClose={onClose}>
      <label className="field">
        {i18nText('分享方式')}
        <select
          aria-label={i18nText('分享方式')}
          disabled={busy}
          value={method}
          onChange={(event) => {
            setMethod(event.target.value as 'GET' | 'PUT');
            setResult(undefined);
            setCopied(false);
          }}
        >
          <option value="GET">{i18nText('临时下载链接（GET）')}</option>
          <option value="PUT">{i18nText('临时上传链接（PUT）')}</option>
        </select>
      </label>
      {method === 'PUT' && (
        <>
          <label className="field">
            {i18nText('上传目标对象路径')}
            <input
              aria-label={i18nText('上传链接目标路径')}
              value={targetKey}
              disabled={busy}
              onChange={(event) => {
                setTargetKey(event.target.value);
                setResult(undefined);
              }}
            />
          </label>
          <label className="field">
            {i18nText('Content-Type（可选）')}
            <input
              aria-label={i18nText('上传链接 Content-Type')}
              value={contentType}
              disabled={busy}
              onChange={(event) => {
                setContentType(event.target.value);
                setResult(undefined);
              }}
            />
          </label>
          <p className="selection-note">
            {i18nText(
              '持有链接者可在有效期内上传到这个路径；目标已存在时拒绝写入。请选未使用的路径，并按示例发送必需的请求头。',
            )}
          </p>
        </>
      )}
      <label className="field">
        {i18nText('链接有效期')}
        <select
          aria-label={i18nText('链接有效期')}
          value={expires}
          disabled={busy}
          onChange={(e) => {
            setExpires(Number(e.target.value));
            setResult(undefined);
            setCopied(false);
          }}
        >
          <option value={900}>{i18nText('15 分钟')}</option>
          <option value={3600}>{i18nText('1 小时')}</option>
          <option value={86400}>{i18nText('1 天')}</option>
          <option value={604800}>{i18nText('7 天')}</option>
          <option value={0}>{i18nText('自定义')}</option>
        </select>
      </label>
      {!expires && (
        <div className="form-grid">
          <label className="field">
            {i18nText('自定义时长')}
            <input
              aria-label={i18nText('自定义有效期')}
              type="number"
              min={1}
              max={10080}
              value={customCount}
              onChange={(event) => {
                setCustomCount(Number(event.target.value));
                setResult(undefined);
              }}
            />
          </label>
          <label className="field">
            {i18nText('单位')}
            <select
              aria-label={i18nText('有效期单位')}
              value={customUnit}
              onChange={(event) => {
                setCustomUnit(Number(event.target.value));
                setResult(undefined);
              }}
            >
              <option value={60}>{i18nText('分钟')}</option>
              <option value={3600}>{i18nText('小时')}</option>
              <option value={86400}>{i18nText('天')}</option>
            </select>
          </label>
        </div>
      )}
      {method === 'GET' && (
        <>
          <label className="remember-field">
            <input
              type="checkbox"
              checked={download}
              onChange={(event) => {
                setDownload(event.target.checked);
                setResult(undefined);
              }}
            />
            {i18nText('强制浏览器下载')}
          </label>
          {download && (
            <label className="field">
              {i18nText('下载文件名')}
              <input
                aria-label={i18nText('分享下载文件名')}
                value={filename}
                onChange={(event) => {
                  setFilename(event.target.value);
                  setResult(undefined);
                }}
              />
            </label>
          )}
        </>
      )}
      <p className="selection-note">
        {i18nText('持有链接的人可在有效期内访问该文件。使用临时凭据时，链接会随凭据提前失效。')}
      </p>
      {result && (
        <div className="share-result">
          <label className="field">
            {method === 'GET' ? i18nText('签名下载链接') : i18nText('签名上传链接')}
            <textarea
              aria-label={method === 'GET' ? i18nText('签名下载链接') : i18nText('签名上传链接')}
              readOnly
              value={result.url}
              rows={4}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <p className="selection-note">
            {i18nText('预计到期：')}
            {new Date(result.expiresAt).toLocaleString()}
          </p>
          <ShareQr value={result.url} />
          {method === 'PUT' && (
            <label className="field">
              {i18nText('curl 上传示例')}
              <textarea
                aria-label={i18nText('curl 上传示例')}
                readOnly
                rows={5}
                value={(() => {
                  const windows = window.ossDesk?.platform === 'win32';
                  const quote = (value: string) =>
                    `'${value.replace(/'/g, windows ? "''" : "'\\''")}'`;
                  return `${windows ? 'curl.exe' : 'curl'} --fail -X PUT --upload-file ${quote('本地文件路径')} ${Object.entries(
                    result.headers || {},
                  )
                    .map(([name, value]) => `-H ${quote(`${name}: ${value}`)}`)
                    .join(' ')} ${quote(result.url)}`;
                })()}
              />
            </label>
          )}
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {i18nText(error)}
        </p>
      )}
      <div className="modal-footer right">
        <button className="button ghost" onClick={onClose}>
          {i18nText('关闭')}
        </button>
        {result ? (
          <button className="button primary" onClick={() => void copy()}>
            <Copy size={14} />
            {copied ? i18nText('已复制') : i18nText('复制链接')}
          </button>
        ) : (
          <button className="button primary" disabled={busy} onClick={() => void generate()}>
            {busy ? <Loader2 size={14} className="spin" /> : <Link size={14} />}
            {i18nText('生成链接')}
          </button>
        )}
      </div>
    </Modal>
  );
}
