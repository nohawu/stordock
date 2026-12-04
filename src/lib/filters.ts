import type { StorageObject } from '../types';
export type ObjectFilters = {
  minSize?: number;
  maxSize?: number;
  after?: string;
  before?: string;
  storageClass?: string;
  extensions?: string;
};
export function matchesFilters(object: StorageObject, filter: ObjectFilters = {}) {
  const active = Object.values(filter).some((value) => value !== undefined && value !== '');
  if (object.kind === 'folder') return !active;
  if (filter.minSize !== undefined && object.size < filter.minSize) return false;
  if (filter.maxSize !== undefined && object.size > filter.maxSize) return false;
  const modified = Date.parse(object.lastModified);
  if (filter.after && (!Number.isFinite(modified) || modified < Date.parse(filter.after)))
    return false;
  if (filter.before && (!Number.isFinite(modified) || modified > Date.parse(filter.before)))
    return false;
  if (
    filter.storageClass &&
    object.storageClass.toLowerCase() !== filter.storageClass.toLowerCase()
  )
    return false;
  const extensions = (filter.extensions || '')
    .toLowerCase()
    .split(/[,，\s]+/)
    .filter(Boolean)
    .map((item) => (item.startsWith('.') ? item : `.${item}`));
  return (
    !extensions.length ||
    extensions.some((extension) => object.key.toLowerCase().endsWith(extension))
  );
}
export function validFilters(value: unknown): ObjectFilters {
  if (!value || typeof value !== 'object') return {};
  const input = value as ObjectFilters,
    result: ObjectFilters = {};
  for (const field of ['minSize', 'maxSize'] as const)
    if (typeof input[field] === 'number' && Number.isFinite(input[field]) && input[field]! >= 0)
      result[field] = input[field];
  for (const field of ['after', 'before'] as const)
    if (typeof input[field] === 'string' && Number.isFinite(Date.parse(input[field]!)))
      result[field] = input[field];
  for (const field of ['storageClass', 'extensions'] as const)
    if (
      typeof input[field] === 'string' &&
      input[field]!.length <= 200 &&
      !/[\x00-\x1f]/.test(input[field]!)
    )
      result[field] = input[field];
  return result;
}
