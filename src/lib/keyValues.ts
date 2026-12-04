export type KeyValueRow = { key: string; value: string };
export type KeyValueKind = 'metadata' | 'tags' | 'domains';
export function keyValueErrors(rows: KeyValueRow[], kind: KeyValueKind) {
  const errors = rows.map(({ key, value }, index) => {
    if (!key || key.length > 128 || value.length > 2048 || /[\x00-\x1f\x7f]/.test(key + value))
      return '键不能为空且不超过 128 字符；值不超过 2048 字符，不能包含控制字符';
    if (
      rows.some(
        (row, other) =>
          other !== index &&
          (kind === 'tags' ? row.key === key : row.key.toLowerCase() === key.toLowerCase()),
      )
    )
      return '键名重复';
    if (kind === 'metadata' && (!/^[A-Za-z0-9_-]+$/.test(key) || /[^\x20-\x7e]/.test(value)))
      return '元数据键仅支持字母、数字、下划线和连字符，值需为可打印 ASCII';
    return '';
  });
  const limit = kind === 'tags' ? 10 : 100;
  const error =
    rows.length > limit
      ? `最多 ${limit} 组键值对`
      : kind === 'metadata' &&
          new TextEncoder().encode(rows.map((row) => row.key + row.value).join('')).length > 8192
        ? '自定义元数据不能超过 8 KB'
        : '';
  return { errors, error };
}
export function parseKeyValues(text: string, kind: KeyValueKind): Record<string, string> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('请输入有效的 JSON 键值对');
  }
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.values(value).some((item) => typeof item !== 'string')
  )
    throw new Error('请输入字符串键值对对象');
  const rows = Object.entries(value).map(([key, value]) => ({ key, value: value as string }));
  const { error, errors } = keyValueErrors(rows, kind);
  if (error || errors.some(Boolean)) throw new Error(error || errors.find(Boolean));
  return value as Record<string, string>;
}
