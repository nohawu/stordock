import { memo, useEffect, useLayoutEffect, useRef } from 'react';
import { ArrowRight, Columns2, Copy, X } from 'lucide-react';
import { t as i18nText } from '../i18n/index';

export const TabContextMenu = memo(function TabContextMenu({
  x,
  y,
  onClone,
  onOpenSplit,
  onCloseOthers,
  onCloseRight,
  onClose,
}: {
  x: number;
  y: number;
  onClone(): void;
  onOpenSplit(): void;
  onCloseOthers(): void;
  onCloseRight(): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - bounds.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - bounds.height - 8))}px`;
  }, [x, y]);

  useEffect(() => {
    const dismiss = (event: Event) => {
      if (!(event.target instanceof Node) || !ref.current?.contains(event.target)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', dismiss);
    window.addEventListener('resize', dismiss);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('resize', dismiss);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="object-context-menu tab-context-menu"
      aria-label={i18nText('标签操作')}
      style={{ left: x, top: y }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <button onClick={onClone}>
        <Copy size={13} />
        {i18nText('复制标签')}
      </button>
      <button onClick={onOpenSplit}>
        <Columns2 size={13} />
        {i18nText('在右侧分屏打开')}
      </button>
      <hr className="menu-divider" />
      <button onClick={onCloseOthers}>
        <X size={13} />
        {i18nText('关闭其他标签')}
      </button>
      <button onClick={onCloseRight}>
        <ArrowRight size={13} />
        {i18nText('关闭右侧标签')}
      </button>
    </div>
  );
});
