import { t as i18nText } from '../i18n/index';
import { Columns3 } from 'lucide-react';
import { useRef } from 'react';
import { Popover } from './Popover';
export const columnDefaults = {
  name: 320,
  size: 100,
  storage: 115,
  date: 170,
  etag: 240,
  path: 320,
};
export type ColumnId = keyof typeof columnDefaults;
export type ColumnPrefs = {
  hidden: ColumnId[];
  widths: typeof columnDefaults;
};
export function readColumns(): ColumnPrefs {
  const fallback: ColumnPrefs = {
    hidden: ['etag', 'path'],
    widths: {
      ...columnDefaults,
    },
  };
  try {
    const value = JSON.parse(localStorage.getItem('stordock-columns') || 'null');
    if (!value) return fallback;
    return {
      hidden: Array.isArray(value.hidden)
        ? value.hidden.filter((key: ColumnId) => key !== 'name' && key in columnDefaults)
        : fallback.hidden,
      widths: Object.fromEntries(
        Object.entries(columnDefaults).map(([key, width]) => [
          key,
          Number.isFinite(value.widths?.[key])
            ? Math.max(70, Math.min(800, value.widths[key]))
            : width,
        ]),
      ) as typeof columnDefaults,
    };
  } catch {
    return fallback;
  }
}
const labels = {
  name: '文件名称',
  size: '大小',
  storage: '存储类型',
  date: '修改时间',
  etag: 'ETag',
  path: '完整相对路径',
};
export function ColumnsControl({
  value,
  onChange,
}: {
  value: ColumnPrefs;
  onChange(value: ColumnPrefs): void;
}) {
  return (
    <Popover
      className="columns-control"
      panelClassName="columns-popover"
      trigger={({ open, toggle, ...aria }) => (
        <button
          type="button"
          className={`toolbar-popover-trigger ${open ? 'is-active' : ''}`}
          title={i18nText('显示列')}
          aria-label={i18nText('显示列')}
          onClick={toggle}
          {...aria}
        >
          <Columns3 size={14} />
          <span className="trigger-label">{i18nText('列')}</span>
        </button>
      )}
    >
      <div className="popover-header">
        <strong>{i18nText('显示列')}</strong>
      </div>
      <div className="columns-list">
        {(Object.keys(labels) as ColumnId[]).map((key) => (
          <label className="columns-check-row" key={key}>
            <input
              type="checkbox"
              disabled={key === 'name'}
              checked={!value.hidden.includes(key)}
              onChange={(event) =>
                onChange({
                  ...value,
                  hidden: event.target.checked
                    ? value.hidden.filter((item) => item !== key)
                    : [...value.hidden, key],
                })
              }
            />
            <span>{i18nText(labels[key])}</span>
          </label>
        ))}
      </div>
      <div className="popover-footer">
        <button
          type="button"
          className="button mini"
          onClick={() =>
            onChange({
              hidden: ['etag', 'path'],
              widths: {
                ...columnDefaults,
              },
            })
          }
        >
          {i18nText('恢复默认列')}
        </button>
      </div>
    </Popover>
  );
}
export function ColumnResize({
  name,
  width,
  onChange,
}: {
  name: ColumnId;
  width: number;
  onChange(width: number): void;
}) {
  const start = useRef<
    | {
        x: number;
        width: number;
      }
    | undefined
  >(undefined);
  return (
    <span
      className="column-resize"
      role="separator"
      aria-label={i18nText('调整{0}列宽', [i18nText(labels[name])])}
      aria-valuenow={width}
      aria-valuemin={70}
      aria-valuemax={800}
      aria-orientation="vertical"
      tabIndex={0}
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        start.current = {
          x: event.clientX,
          width,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (start.current)
          onChange(
            Math.max(70, Math.min(800, start.current.width + event.clientX - start.current.x)),
          );
      }}
      onPointerUp={() => {
        start.current = undefined;
      }}
      onPointerCancel={() => {
        start.current = undefined;
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          event.stopPropagation();
          onChange(Math.max(70, Math.min(800, width + (event.key === 'ArrowRight' ? 20 : -20))));
        }
      }}
    />
  );
}
