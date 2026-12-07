import { t as i18nText } from '../i18n/index';
import {
  Download,
  Eye,
  FileQuestion,
  Files,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  X,
  Link,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useState, useRef } from 'react';
import type { Connection, Preview, StorageObject } from '../types';
import { extension, formatBytes } from '../lib/objects';
import { ObjectIcon } from './ObjectIcon';
import { ObjectDetails } from './ObjectDetails';
import { MediaContent } from './MediaContent';
import { TextPreview } from './TextPreview';
import { storage } from '../lib/storage';
import { FolderStats } from './FolderStats';

const Lightbox = lazy(() => import('./Lightbox').then((m) => ({ default: m.Lightbox })));
const TextEditor = lazy(() => import('./TextEditor').then((m) => ({ default: m.TextEditor })));
const ZipPreview = lazy(() => import('./ZipPreview').then((m) => ({ default: m.ZipPreview })));
export function PreviewPanel({
  object,
  selection,
  preview,
  loading,
  error,
  onClose,
  onDownload,
  bucket,
  downloadBusy,
  onRetry,
  onCopyError,
  previewVersion,
  onShare,
  onManage,
  connection,
  region,
  images = [],
  onChanged,
  revision = 0,
}: {
  object?: StorageObject;
  selection: StorageObject[];
  preview?: Preview;
  loading: boolean;
  error?: string;
  onClose(): void;
  onDownload(): void;
  bucket: string;
  connection?: Connection;
  region: string;
  downloadBusy: boolean;
  onRetry(): void;
  onCopyError(): void;
  previewVersion: number;
  onShare?: () => void;
  onManage?: () => void;
  images?: StorageObject[];
  onChanged?(): void;
  revision?: number;
}) {
  const [tab, setTab] = useState<'preview' | 'info'>('preview');
  const segmentRequest = useRef(0);
  const [lightbox, setLightbox] = useState(false),
    [editor, setEditor] = useState(false),
    [dimensions, setDimensions] = useState(''),
    [segment, setSegment] = useState<Preview>(),
    [segmentBusy, setSegmentBusy] = useState(false),
    [segmentError, setSegmentError] = useState('');
  useEffect(() => {
    setLightbox(false);
    setEditor(false);
    setDimensions('');
    setSegment(undefined);
    setSegmentError('');
    setSegmentBusy(false);
    segmentRequest.current++;
    return () => {
      segmentRequest.current++;
    };
  }, [connection?.id, bucket, object?.key, previewVersion, preview?.etag]);
  async function loadSegment(position: 'head' | 'tail') {
    if (!object || !connection) return;
    const request = ++segmentRequest.current;
    setSegmentBusy(true);
    setSegmentError('');
    try {
      const result = await storage.feature<Preview>('object:preview-range', {
        connectionId: connection.id,
        bucket,
        key: object.key,
        position,
        etag: preview?.etag,
      });
      if (request === segmentRequest.current) setSegment(result);
    } catch (error) {
      if (request === segmentRequest.current)
        setSegmentError(error instanceof Error ? error.message : '分段读取失败');
    } finally {
      if (request === segmentRequest.current) setSegmentBusy(false);
    }
  }
  useEffect(() => {
    setTab('preview');
  }, [previewVersion]);
  const single = selection.length === 1 ? selection[0] : undefined;
  const selectedFiles = selection.filter((item) => item.kind === 'file');
  return (
    <aside className="inspector" aria-label={i18nText('文件预览')}>
      <div className="inspector-heading">
        <strong>
          <Eye size={14} />
          {i18nText(' 文件详情')}
        </strong>
        <button className="icon-button" aria-label={i18nText('关闭预览')} onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      {selection.length > 1 ? (
        <>
          <div className="inspector-scroll">
            <div className="inspector-selection">
              <Files size={30} strokeWidth={1.3} />
              <h3>
                {i18nText('已选择 ')}
                {selection.length}
                {i18nText(' 项')}
              </h3>
              <p>
                {selectedFiles.length}
                {i18nText(' 个文件 · ')}
                {selection.length - selectedFiles.length}
                {i18nText(' 个文件夹')}
              </p>
            </div>
            <div className="metadata">
              <div className="section-label">{i18nText('选择摘要')}</div>
              <dl>
                <div>
                  <dt>{i18nText('文件总大小')}</dt>
                  <dd>{formatBytes(selectedFiles.reduce((sum, item) => sum + item.size, 0))}</dd>
                </div>
                <div>
                  <dt>{i18nText('存储桶')}</dt>
                  <dd>{bucket}</dd>
                </div>
              </dl>
              <p className="selection-note">
                {i18nText('大小仅统计所选文件，不包含文件夹内的内容。')}
              </p>
            </div>
          </div>
          <div className="inspector-footer">
            <div className="inspector-footer-actions">
              <button
                className="button primary"
                disabled={downloadBusy || !selection.length}
                onClick={onDownload}
              >
                <Download size={14} />
                {i18nText('下载所选 (')}
                {selection.length})
              </button>
            </div>
          </div>
        </>
      ) : single?.kind === 'folder' ? (
        <>
          <div className="inspector-scroll">
            <div className="inspector-file">
              <ObjectIcon object={single} size={26} />
              <h3 title={single.name}>{single.name}</h3>
              <span>{i18nText('文件夹')}</span>
            </div>
            <ObjectDetails
              key={`${connection?.id}/${bucket}/${single.key}`}
              object={single}
              connection={connection}
              bucket={bucket}
              region={region}
              active={false}
              onCopyError={onCopyError}
            />
            {connection && (
              <FolderStats
                connectionId={connection.id}
                bucket={bucket}
                prefix={single.key}
                revision={revision}
              />
            )}
          </div>
          <div className="inspector-footer">
            <div className="inspector-footer-actions">
              <button className="button primary" disabled={downloadBusy} onClick={onDownload}>
                <Download size={14} />
                {i18nText('下载文件夹')}
              </button>
            </div>
          </div>
        </>
      ) : !object ? (
        <div className="inspector-empty">
          <span className="empty-preview-icon">
            <Eye size={28} strokeWidth={1.2} />
          </span>
          <h3>{i18nText('未选择文件')}</h3>
          <p>
            {i18nText('选择一个文件，即可查看')}
            <br />
            {i18nText('内容预览与对象信息')}
          </p>
          <span className="subtle-note">{i18nText('图片 · 文本 · JSON · Markdown · PDF')}</span>
        </div>
      ) : (
        <>
          <div className="inspector-file">
            <ObjectIcon object={object} size={22} />
            <h3 title={object.name}>{object.name}</h3>
            <span>
              {extension(object.name).toUpperCase()}
              {i18nText(' 文件 ')}
              <i /> {formatBytes(object.size)}
            </span>
          </div>
          <div className="inspector-tabs">
            <button className={tab === 'preview' ? 'active' : ''} onClick={() => setTab('preview')}>
              {i18nText('内容预览')}
            </button>
            <button className={tab === 'info' ? 'active' : ''} onClick={() => setTab('info')}>
              {i18nText('对象信息')}
            </button>
          </div>
          <div className="inspector-scroll">
            {tab === 'preview' && (
              <div className="preview-content">
                {loading ? (
                  <div className="preview-placeholder">
                    <Loader2 className="spin" size={24} />
                    <p>{i18nText('正在读取文件…')}</p>
                  </div>
                ) : error ? (
                  <div className="preview-placeholder error-text">
                    <FileQuestion size={28} />
                    <p>{i18nText(error)}</p>
                    <button className="button secondary" onClick={onRetry}>
                      <RefreshCw size={14} />
                      {i18nText('重新预览')}
                    </button>
                  </div>
                ) : preview?.kind === 'image' ? (
                  <>
                    <div className="image-preview checkerboard">
                      <button
                        className="image-lightbox-trigger"
                        aria-label={i18nText('打开图片灯箱')}
                        onClick={() => setLightbox(true)}
                      >
                        <img
                          src={preview.content}
                          alt={object.name}
                          onLoad={(event) =>
                            setDimensions(
                              `${event.currentTarget.naturalWidth} × ${event.currentTarget.naturalHeight}`,
                            )
                          }
                        />
                      </button>
                    </div>
                    <span className="preview-caption">
                      <Eye size={12} />
                      {i18nText(' 图片预览 · ')}
                      {dimensions || i18nText('点击放大')}
                    </span>
                  </>
                ) : preview?.kind === 'text' ? (
                  <TextPreview
                    content={preview.content || ''}
                    name={object.name}
                    onEdit={
                      (preview.etag || object.etag) && preview.size <= 1024 * 1024
                        ? () => setEditor(true)
                        : undefined
                    }
                  />
                ) : preview?.kind === 'large-text' ? (
                  <>
                    <p className="selection-note">
                      {i18nText('大文本按需读取 64 KB，不下载整个对象。')}
                    </p>
                    <div className="feature-actions">
                      <button
                        className="button mini"
                        disabled={segmentBusy}
                        onClick={() => void loadSegment('head')}
                      >
                        {i18nText('预览开头 64 KB')}
                      </button>
                      <button
                        className="button mini"
                        disabled={segmentBusy}
                        onClick={() => void loadSegment('tail')}
                      >
                        {i18nText('预览末尾 64 KB（Tail）')}
                      </button>
                    </div>
                    {segmentBusy && <p>{i18nText('正在读取…')}</p>}
                    {segment && (
                      <>
                        <small>
                          {i18nText('字节范围 ')}
                          {segment.range?.start}–{segment.range?.end}
                        </small>
                        <pre className="text-preview">{segment.content}</pre>
                      </>
                    )}
                    {segmentError && (
                      <p role="alert" className="inline-error">
                        {i18nText(segmentError)}
                      </p>
                    )}
                  </>
                ) : preview && ['pdf', 'audio', 'video'].includes(preview.kind) && connection ? (
                  <MediaContent
                    connectionId={connection.id}
                    bucket={bucket}
                    objectKey={object.key}
                    kind={preview.kind as 'pdf' | 'audio' | 'video'}
                  />
                ) : extension(object.name) === 'zip' && connection ? (
                  <Suspense fallback={null}>
                    <ZipPreview
                      key={`${connection.id}/${bucket}/${object.key}`}
                      connectionId={connection.id}
                      bucket={bucket}
                      objectKey={object.key}
                    />
                  </Suspense>
                ) : (
                  <div className="preview-placeholder">
                    <FileQuestion size={30} strokeWidth={1.3} />
                    <strong>{i18nText('暂不支持在线预览')}</strong>
                    <p>{i18nText('图片支持 10 MB 以内，文本可分段查看。其他格式可下载后查看。')}</p>
                  </div>
                )}
              </div>
            )}
            <ObjectDetails
              key={`${connection?.id}/${bucket}/${object.key}/${object.etag}/${object.lastModified}`}
              object={object}
              connection={connection}
              bucket={bucket}
              region={region}
              active={tab === 'info'}
              previewSize={preview?.size}
              onCopyError={onCopyError}
            />
          </div>
          <Suspense fallback={null}>
            {lightbox && connection && (
              <Lightbox
                connectionId={connection.id}
                bucket={bucket}
                object={object}
                images={images}
                initialContent={preview?.kind === 'image' ? preview.content : undefined}
                onClose={() => setLightbox(false)}
              />
            )}
            {editor && connection && (
              <TextEditor
                connectionId={connection.id}
                bucket={bucket}
                objectKey={object.key}
                etag={preview?.etag || object.etag || ''}
                content={preview?.content || ''}
                onClose={() => setEditor(false)}
                onSaved={() => {
                  onChanged?.();
                  onRetry();
                }}
              />
            )}
          </Suspense>
          <div className="inspector-footer">
            <div className="inspector-footer-actions">
              <button className="button primary" disabled={downloadBusy} onClick={onDownload}>
                <Download size={14} />
                {i18nText('下载文件')}
              </button>
              {onShare && (
                <button
                  className="button secondary inspector-action-compact"
                  aria-label={i18nText('分享文件')}
                  title={i18nText('分享文件')}
                  onClick={onShare}
                >
                  <Link size={14} />
                  <span>{i18nText('分享')}</span>
                </button>
              )}
              {onManage && (
                <button
                  className="button secondary inspector-action-compact"
                  aria-label={i18nText('管理属性、版本与归档')}
                  title={i18nText('管理属性、版本与归档')}
                  onClick={onManage}
                >
                  <SlidersHorizontal size={14} />
                  <span>{i18nText('管理')}</span>
                </button>
              )}
            </div>
            <span className="inspector-connection-meta">
              <span className="status-dot" />
              {connection?.endpoint.startsWith('http:')
                ? i18nText('HTTP 连接')
                : i18nText('TLS 加密连接')}
            </span>
          </div>
        </>
      )}
    </aside>
  );
}
