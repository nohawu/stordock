import { t as i18nText } from '../i18n/index';
import { useRef } from 'react';
export function ResizeHandle({
  side,
  width,
  min,
  max,
  onResize,
  onReset,
}: {
  side: 'sidebar' | 'inspector';
  width: number;
  min: number;
  max: number;
  onResize(width: number): void;
  onReset(): void;
}) {
  const origin = useRef({
    x: 0,
    width: 0,
  });
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={side === 'sidebar' ? i18nText('调整侧栏宽度') : i18nText('调整详情栏宽度')}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(width)}
      className={`resize-handle resize-${side}`}
      style={
        side === 'sidebar'
          ? {
              left: width - 2,
            }
          : {
              right: width - 2,
            }
      }
      onDoubleClick={onReset}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        origin.current = {
          x: event.clientX,
          width,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          onResize(
            Math.max(
              min,
              Math.min(
                max,
                origin.current.width +
                  (event.clientX - origin.current.x) * (side === 'sidebar' ? 1 : -1),
              ),
            ),
          );
      }}
      onPointerUp={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Home') {
          event.preventDefault();
          onReset();
        } else if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
          event.preventDefault();
          onResize(
            Math.max(
              min,
              Math.min(
                max,
                width + (event.key === 'ArrowRight' ? 10 : -10) * (side === 'sidebar' ? 1 : -1),
              ),
            ),
          );
        }
      }}
    />
  );
}
