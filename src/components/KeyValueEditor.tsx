import { t as i18nText } from '../i18n/index';
import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  keyValueErrors,
  parseKeyValues,
  type KeyValueRow,
  type KeyValueKind,
} from '../lib/keyValues';
export function KeyValueEditor({
  label,
  value,
  onChange,
  kind,
  disabled,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
  kind: KeyValueKind;
  disabled?: boolean;
}) {
  const [mode, setMode] = useState<'form' | 'json'>('form');
  const [rows, setRows] = useState<KeyValueRow[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    try {
      const parsed = JSON.parse(value);
      if (
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        Object.values(parsed).every((v) => typeof v === 'string')
      ) {
        setRows(
          Object.entries(parsed).map(([key, value]) => ({
            key,
            value: value as string,
          })),
        );
      }
    } catch {
      /* Keep form drafts while JSON is incomplete. */
    }
  }, [value]);
  const validation = keyValueErrors(rows, kind);
  function update(next: KeyValueRow[]) {
    setRows(next);
    // Preserve duplicate rows in the draft; invalid forms cannot be submitted.
    const result = keyValueErrors(next, kind);
    onChange(
      result.error || result.errors.some(Boolean)
        ? ''
        : JSON.stringify(Object.fromEntries(next.map((row) => [row.key, row.value])), null, 2),
    );
  }
  return (
    <div className="kv-editor">
      <div className="kv-heading">
        <strong>{i18nText(label)}</strong>
        <button
          type="button"
          className="button mini"
          disabled={disabled}
          onClick={() => {
            try {
              if (mode === 'json') {
                parseKeyValues(value, kind);
                setMode('form');
              } else if (!validation.error && !validation.errors.some(Boolean)) setMode('json');
              setError('');
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          {mode === 'form' ? i18nText('JSON 模式') : i18nText('表单模式')}
        </button>
      </div>
      {mode === 'json' ? (
        <textarea
          aria-label={i18nText(label)}
          rows={6}
          value={value}
          disabled={disabled}
          onChange={(e) => {
            onChange(e.target.value);
            try {
              parseKeyValues(e.target.value, kind);
              setError('');
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        />
      ) : (
        <>
          {rows.map((row, index) => (
            <div className="kv-row" key={index}>
              <input
                aria-label={i18nText('{0}键 {1}', [i18nText(label), index + 1])}
                placeholder={i18nText('键')}
                value={row.key}
                disabled={disabled}
                aria-invalid={!!validation.errors[index]}
                onChange={(e) =>
                  update(
                    rows.map((r, i) =>
                      i === index
                        ? {
                            ...r,
                            key: e.target.value,
                          }
                        : r,
                    ),
                  )
                }
              />
              <input
                aria-label={i18nText('{0}值 {1}', [i18nText(label), index + 1])}
                placeholder={i18nText('值')}
                value={row.value}
                disabled={disabled}
                onChange={(e) =>
                  update(
                    rows.map((r, i) =>
                      i === index
                        ? {
                            ...r,
                            value: e.target.value,
                          }
                        : r,
                    ),
                  )
                }
              />
              <button
                type="button"
                className="icon-button"
                disabled={disabled}
                aria-label={i18nText('删除{0}行 {1}', [i18nText(label), index + 1])}
                onClick={() => update(rows.filter((_, i) => i !== index))}
              >
                <Trash2 size={14} />
              </button>
              {validation.errors[index] && (
                <small className="inline-error">{validation.errors[index]}</small>
              )}
            </div>
          ))}
          <button
            type="button"
            className="button mini"
            disabled={disabled || rows.length >= (kind === 'tags' ? 10 : 100)}
            onClick={() =>
              update([
                ...rows,
                {
                  key: '',
                  value: '',
                },
              ])
            }
          >
            <Plus size={13} />
            {i18nText('添加键值对')}
          </button>
        </>
      )}
      {(error || validation.error) && (
        <p className="inline-error" role="alert">
          {error || validation.error}
        </p>
      )}
    </div>
  );
}
