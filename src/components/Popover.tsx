import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

const POPOVER_EVENT = 'stordock:popover-open';

export function Popover({
  className = '',
  panelClassName = '',
  align = 'right',
  trigger,
  children,
}: {
  className?: string;
  panelClassName?: string;
  align?: 'left' | 'right';
  trigger(props: {
    open: boolean;
    toggle(): void;
    'aria-expanded': boolean;
    'aria-haspopup': 'dialog';
  }): ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    window.dispatchEvent(new CustomEvent(POPOVER_EVENT, { detail: id }));
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    const onOtherOpen = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener(POPOVER_EVENT, onOtherOpen);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener(POPOVER_EVENT, onOtherOpen);
    };
  }, [open, id]);

  const close = () => setOpen(false);
  const toggle = () => setOpen((value) => !value);

  return (
    <div ref={rootRef} className={`popover-anchor ${open ? 'is-open' : ''} ${className}`}>
      {trigger({
        open,
        toggle,
        'aria-expanded': open,
        'aria-haspopup': 'dialog',
      })}
      {open && (
        <div className={`popover-panel popover-${align} ${panelClassName}`} role="region">
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
}
