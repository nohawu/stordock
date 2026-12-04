import { t as i18nText } from '../i18n/index';
import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
export default function PdfPreview({ url }: { url: string }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    [document, setDocument] = useState<PDFDocumentProxy>(),
    [page, setPage] = useState(1),
    [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    let task: ReturnType<(typeof import('pdfjs-dist'))['getDocument']> | undefined;
    setError('');
    setDocument(undefined);
    setPage(1);
    void import('pdfjs-dist')
      .then((pdf) => {
        if (!alive) return;
        pdf.GlobalWorkerOptions.workerSrc = workerUrl;
        task = pdf.getDocument({
          url,
          cMapUrl: new URL('pdf-assets/cmaps/', window.document.baseURI).href,
          cMapPacked: true,
          standardFontDataUrl: new URL('pdf-assets/standard_fonts/', window.document.baseURI).href,
          useWasm: true,
          wasmUrl: new URL('pdf-assets/wasm/', window.document.baseURI).href,
          disableFontFace: true,
          useSystemFonts: true,
        });
        return task.promise;
      })
      .then((result) => {
        if (alive && result) setDocument(result);
      })
      .catch((error) => {
        if (alive) setError(`PDF 预览失败：${error.message}`);
      });
    return () => {
      alive = false;
      void task?.destroy();
    };
  }, [url]);
  useEffect(() => {
    if (!document || !canvas.current) return;
    let cancelled = false;
    let render: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
    void document
      .getPage(page)
      .then((pdfPage) => {
        if (cancelled || !canvas.current) return;
        const viewport = pdfPage.getViewport({
          scale: 1,
        });
        if (
          !Number.isFinite(viewport.width) ||
          !Number.isFinite(viewport.height) ||
          viewport.width <= 0 ||
          viewport.height <= 0
        )
          throw new Error('PDF 页面尺寸无效');
        const scale = Math.min(1.5, 500 / viewport.width, 800 / viewport.height);
        const view = pdfPage.getViewport({
          scale,
        });
        const target = canvas.current;
        target.width = Math.max(1, Math.ceil(view.width));
        target.height = Math.max(1, Math.ceil(view.height));
        render = pdfPage.render({
          canvas: target,
          viewport: view,
        });
        return render.promise;
      })
      .catch((error) => {
        if (!cancelled) setError(error.message);
      });
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [document, page]);
  return (
    <div className="pdf-preview">
      {document && (
        <div className="feature-actions">
          <button
            className="button mini"
            disabled={page <= 1}
            onClick={() => setPage((value) => value - 1)}
          >
            {i18nText('上一页')}
          </button>
          <span>
            {page} / {document.numPages}
          </span>
          <button
            className="button mini"
            disabled={page >= document.numPages}
            onClick={() => setPage((value) => value + 1)}
          >
            {i18nText('下一页')}
          </button>
        </div>
      )}
      <canvas ref={canvas} aria-label={i18nText('PDF 页面')} />
      {!document && !error && <p>{i18nText('正在加载 PDF…')}</p>}
      {error && (
        <p role="alert" className="inline-error">
          {i18nText(error)}
        </p>
      )}
    </div>
  );
}
