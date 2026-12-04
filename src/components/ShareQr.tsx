import { t as i18nText } from '../i18n/index';
import { useMemo } from 'react';
import qrcode from 'qrcode-generator';
export function ShareQr({ value }: { value: string }) {
  const result = useMemo(() => {
    try {
      const qr = qrcode(0, 'L');
      qr.addData(value);
      qr.make();
      const size = qr.getModuleCount();
      let path = '';
      for (let row = 0; row < size; row++)
        for (let col = 0; col < size; col++)
          if (qr.isDark(row, col)) path += `M${col + 4} ${row + 4}h1v1h-1z`;
      return {
        size: size + 8,
        path,
      };
    } catch {
      return undefined;
    }
  }, [value]);
  return result ? (
    <svg
      className="share-qr"
      role="img"
      aria-label={i18nText('分享链接二维码')}
      viewBox={`0 0 ${result.size} ${result.size}`}
      shapeRendering="crispEdges"
    >
      <rect width={result.size} height={result.size} fill="white" />
      <path d={result.path} fill="black" />
    </svg>
  ) : (
    <p className="selection-note">{i18nText('链接过长，无法生成二维码，请复制完整链接。')}</p>
  );
}
