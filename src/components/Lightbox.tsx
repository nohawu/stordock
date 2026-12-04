import { t as i18nText } from '../i18n/index';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Download, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { Modal } from './Modal';
import { storage } from '../lib/storage';
import type { StorageObject } from '../types';
export function Lightbox({
  connectionId,
  bucket,
  object,
  images,
  initialContent,
  onClose,
}: {
  connectionId: string;
  bucket: string;
  object: StorageObject;
  images: StorageObject[];
  initialContent?: string;
  onClose(): void;
}) {
  const [current, setCurrent] = useState(object),
    [content, setContent] = useState(initialContent),
    [zoom, setZoom] = useState(1),
    [rotation, setRotation] = useState(0),
    [natural, setNatural] = useState({
      width: 0,
      height: 0,
    }),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLDivElement>(null);
  const candidates = images.some((item) => item.key === current.key) ? images : [current],
    index = candidates.findIndex((item) => item.key === current.key);
  function navigate(direction: number) {
    const next = candidates[index + direction];
    if (next) {
      setCurrent(next);
      setZoom(1);
      setRotation(0);
      setNatural({
        width: 0,
        height: 0,
      });
    }
  }
  useEffect(() => {
    let alive = true;
    setError('');
    if (current.key === object.key && initialContent) {
      setContent(initialContent);
      return;
    }
    setContent(undefined);
    void storage
      .preview(connectionId, bucket, current)
      .then((result) => {
        if (!alive) return;
        if (result.kind !== 'image') throw new Error('当前图片超过预览限制');
        setContent(result.content);
      })
      .catch((error) => {
        if (alive) setError(error.message);
      });
    return () => {
      alive = false;
    };
  }, [current.key, current.etag]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      setZoom((value) => Math.max(0.1, Math.min(20, value * (event.deltaY < 0 ? 1.15 : 1 / 1.15))));
    };
    element.addEventListener('wheel', wheel, {
      passive: false,
    });
    return () => element.removeEventListener('wheel', wheel);
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        navigate(event.key === 'ArrowLeft' ? -1 : 1);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const fit = natural.width
    ? Math.min(
        (window.innerWidth - 100) / natural.width,
        (window.innerHeight - 220) / natural.height,
        1,
      )
    : 1;
  return (
    <Modal
      title={current.name}
      subtitle={`${natural.width || '—'} × ${natural.height || '—'} · ${Math.round(zoom * 100)}%`}
      wide
      className="lightbox-modal"
      onClose={onClose}
    >
      <div className="lightbox-toolbar">
        <button
          className="icon-button"
          aria-label={i18nText('上一张图片')}
          disabled={index <= 0}
          onClick={() => navigate(-1)}
        >
          <ArrowLeft size={17} />
        </button>
        <button
          className="icon-button"
          aria-label={i18nText('下一张图片')}
          disabled={index >= candidates.length - 1}
          onClick={() => navigate(1)}
        >
          <ArrowRight size={17} />
        </button>
        <button
          className="icon-button"
          aria-label={i18nText('缩小图片')}
          onClick={() => setZoom((value) => Math.max(0.1, value / 1.25))}
        >
          <ZoomOut size={17} />
        </button>
        <button
          className="icon-button"
          aria-label={i18nText('放大图片')}
          onClick={() => setZoom((value) => Math.min(20, value * 1.25))}
        >
          <ZoomIn size={17} />
        </button>
        <button className="button mini" onClick={() => setZoom(1 / fit)}>
          1:1
        </button>
        <button className="button mini" onClick={() => setZoom(1)}>
          {i18nText('适应窗口')}
        </button>
        <button
          className="icon-button"
          aria-label={i18nText('旋转图片')}
          onClick={() => setRotation((value) => value + 90)}
        >
          <RotateCw size={17} />
        </button>
        <button
          className="button mini"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void storage
              .download(connectionId, bucket, [current])
              .catch((error) => setError(error.message))
              .finally(() => setBusy(false));
          }}
        >
          <Download size={14} />
          {i18nText('下载图片')}
        </button>
      </div>
      <div className="lightbox-canvas checkerboard" ref={canvas}>
        {content ? (
          <img
            src={content}
            alt={current.name}
            onLoad={(event) => {
              setNatural({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              });
              event.currentTarget.closest('dialog')?.classList.add('lightbox-modal');
            }}
            style={{
              width: natural.width ? natural.width * fit : undefined,
              height: natural.height ? natural.height * fit : undefined,
              transform: `scale(${zoom}) rotate(${rotation}deg)`,
            }}
          />
        ) : (
          <p>{error || i18nText('正在读取图片…')}</p>
        )}
      </div>
      {error && (
        <p role="alert" className="inline-error">
          {i18nText(error)}
        </p>
      )}
    </Modal>
  );
}
