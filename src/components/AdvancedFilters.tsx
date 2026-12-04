import { t as i18nText } from '../i18n/index';
import { SlidersHorizontal, X } from 'lucide-react';
import type { ObjectFilters } from '../lib/filters';
import { storageClassLabel } from '../lib/objects';
import { Popover } from './Popover';

const STORAGE_CLASSES = [
  'STANDARD',
  'IA',
  'STANDARD_IA',
  'ONEZONE_IA',
  'INTELLIGENT_TIERING',
  'Archive',
  'GLACIER',
  'GLACIER_IR',
  'ColdArchive',
  'DEEP_ARCHIVE',
  'DeepColdArchive',
];

export type FilterChip = {
  id: string;
  label: string;
  clear(value: ObjectFilters): ObjectFilters;
};

export function activeFilterChips(value: ObjectFilters): FilterChip[] {
  const chips: FilterChip[] = [];
  if (value.minSize !== undefined || value.maxSize !== undefined) {
    const min = value.minSize !== undefined ? `${+(value.minSize / 1048576).toFixed(2)} MB` : '';
    const max = value.maxSize !== undefined ? `${+(value.maxSize / 1048576).toFixed(2)} MB` : '';
    chips.push({
      id: 'size',
      label:
        min && max
          ? `${i18nText('大小')} ${min}–${max}`
          : min
            ? `${i18nText('大小')} ≥ ${min}`
            : `${i18nText('大小')} ≤ ${max}`,
      clear: ({ minSize: _a, maxSize: _b, ...rest }) => rest,
    });
  }
  if (value.after || value.before) {
    const range = [value.after?.replace('T', ' '), value.before?.replace('T', ' ')]
      .filter(Boolean)
      .join(' ~ ');
    chips.push({
      id: 'time',
      label: `${i18nText('修改时间')} ${range}`,
      clear: ({ after: _a, before: _b, ...rest }) => rest,
    });
  }
  if (value.storageClass) {
    chips.push({
      id: 'storageClass',
      label: `${i18nText('存储类型')}：${storageClassLabel(value.storageClass)}`,
      clear: ({ storageClass: _s, ...rest }) => rest,
    });
  }
  if (value.extensions?.trim()) {
    chips.push({
      id: 'extensions',
      label: `${i18nText('扩展名')}：${value.extensions.trim()}`,
      clear: ({ extensions: _e, ...rest }) => rest,
    });
  }
  return chips;
}

export function ActiveFilterBar({
  value,
  onChange,
}: {
  value: ObjectFilters;
  onChange(value: ObjectFilters): void;
}) {
  const chips = activeFilterChips(value);
  if (!chips.length) return null;
  return (
    <div className="active-filters-bar" aria-label={i18nText('已启用筛选条件')}>
      {chips.map((chip) => (
        <span className="filter-chip" key={chip.id}>
          <span>{chip.label}</span>
          <button
            type="button"
            aria-label={i18nText('移除筛选 {0}', [chip.label])}
            onClick={() => onChange(chip.clear(value))}
          >
            <X size={11} />
          </button>
        </span>
      ))}
      <button type="button" className="filter-chip-clear" onClick={() => onChange({})}>
        {i18nText('清空全部')}
      </button>
    </div>
  );
}

export function AdvancedFilters({
  value,
  onChange,
}: {
  value: ObjectFilters;
  onChange(value: ObjectFilters): void;
}) {
  const activeCount = activeFilterChips(value).length;
  return (
    <Popover
      className="advanced-filters"
      panelClassName="advanced-filter-fields"
      trigger={({ open, toggle, ...aria }) => (
        <button
          type="button"
          className={`toolbar-popover-trigger ${open || activeCount ? 'is-active' : ''}`}
          title={i18nText('高级筛选')}
          aria-label={
            activeCount ? `${i18nText('高级筛选')} (${activeCount})` : i18nText('高级筛选')
          }
          onClick={toggle}
          {...aria}
        >
          <SlidersHorizontal size={14} />
          <span className="trigger-label">{i18nText('筛选')}</span>
          {activeCount > 0 && <span className="trigger-badge">{activeCount}</span>}
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="popover-header">
            <strong>{i18nText('高级筛选')}</strong>
            <small>{i18nText('仅作用于已加载文件')}</small>
          </div>
          <div className="filter-group">
            <span className="filter-group-label">{i18nText('文件大小（MB）')}</span>
            <div className="filter-range-row">
              <input
                aria-label={i18nText('最小文件大小 MB')}
                type="number"
                min="0"
                step="any"
                placeholder={i18nText('最小')}
                value={value.minSize === undefined ? '' : value.minSize / 1048576}
                onChange={(event) =>
                  onChange({
                    ...value,
                    minSize:
                      event.target.value === ''
                        ? undefined
                        : Math.max(0, Number(event.target.value)) * 1048576,
                  })
                }
              />
              <span className="range-sep">~</span>
              <input
                aria-label={i18nText('最大文件大小 MB')}
                type="number"
                min="0"
                step="any"
                placeholder={i18nText('最大')}
                value={value.maxSize === undefined ? '' : value.maxSize / 1048576}
                onChange={(event) =>
                  onChange({
                    ...value,
                    maxSize:
                      event.target.value === ''
                        ? undefined
                        : Math.max(0, Number(event.target.value)) * 1048576,
                  })
                }
              />
            </div>
          </div>
          <div className="filter-group">
            <div className="filter-group-head">
              <span className="filter-group-label">{i18nText('修改时间')}</span>
              <div className="filter-quick-chips">
                {[1, 7, 30].map((days) => (
                  <button
                    type="button"
                    className="button mini"
                    key={days}
                    onClick={() =>
                      onChange({
                        ...value,
                        after: new Date(
                          Date.now() - days * 86400000 - new Date().getTimezoneOffset() * 60000,
                        )
                          .toISOString()
                          .slice(0, 16),
                        before: undefined,
                      })
                    }
                  >
                    {days === 1 ? i18nText('近 24 小时') : i18nText('近 {0} 天', [days])}
                  </button>
                ))}
              </div>
            </div>
            <div className="filter-date-stack">
              <input
                aria-label={i18nText('修改时间起始')}
                type="datetime-local"
                value={value.after || ''}
                onChange={(event) =>
                  onChange({
                    ...value,
                    after: event.target.value,
                  })
                }
              />
              <input
                aria-label={i18nText('修改时间结束')}
                type="datetime-local"
                value={value.before || ''}
                onChange={(event) =>
                  onChange({
                    ...value,
                    before: event.target.value,
                  })
                }
              />
            </div>
          </div>
          <div className="filter-two-col">
            <label className="field">
              {i18nText('存储类型')}
              <select
                aria-label={i18nText('筛选存储类型')}
                value={value.storageClass || ''}
                onChange={(event) =>
                  onChange({
                    ...value,
                    storageClass: event.target.value,
                  })
                }
              >
                <option value="">{i18nText('全部')}</option>
                {STORAGE_CLASSES.map((item) => (
                  <option key={item} value={item}>
                    {storageClassLabel(item)} ({item})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              {i18nText('扩展名')}
              <input
                aria-label={i18nText('筛选扩展名')}
                value={value.extensions || ''}
                placeholder=".log, .gz"
                onChange={(event) =>
                  onChange({
                    ...value,
                    extensions: event.target.value.slice(0, 200),
                  })
                }
              />
            </label>
          </div>
          <div className="popover-footer">
            <button
              type="button"
              className="button ghost"
              disabled={!activeCount}
              onClick={() => onChange({})}
            >
              {i18nText('清除高级筛选')}
            </button>
            <button type="button" className="button mini" onClick={close}>
              {i18nText('完成')}
            </button>
          </div>
        </>
      )}
    </Popover>
  );
}
