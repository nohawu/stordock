export function safeLink(value: string) {
  try {
    const url = new URL(value);
    if (
      ['http:', 'https:', 'mailto:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !/[\x00-\x1f\x7f]/.test(value)
    )
      return url.href;
  } catch {}
  return undefined;
}
export function csvRows(content: string, limit = 200) {
  const rows: string[][] = [];
  let row: string[] = [],
    field = '',
    quoted = false;
  for (let index = 0; index < content.length; index++) {
    const character = content[index];
    if (character === '"') {
      if (quoted && content[index + 1] === '"') {
        field += '"';
        index++;
      } else if (!field || quoted) quoted = !quoted;
      else field += character;
    } else if (!quoted && character === ',') {
      row.push(field);
      field = '';
      if (row.length > 100) throw new Error('CSV 列数超过 100 列，请查看源码');
    } else if (!quoted && (character === '\r' || character === '\n')) {
      if (character === '\r' && content[index + 1] === '\n') index++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (rows.length >= limit) return rows;
    } else field += character;
  }
  if (quoted) throw new Error('CSV 引号不完整，请查看源码');
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
