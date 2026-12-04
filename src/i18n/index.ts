import { useSyncExternalStore } from 'react';
import english from './en-US.json';
export type Locale = 'zh-CN' | 'en-US';
let locale: Locale = 'zh-CN';
try {
  if (localStorage.getItem('stordock-locale') === 'en-US') locale = 'en-US';
} catch {}
if (typeof document !== 'undefined') document.documentElement.lang = locale;
const listeners = new Set<() => void>(),
  cache = new Map<string, string>();
const entries = english as Record<string, string>;
const patterns = Object.keys(entries)
  .filter((key) => /\{\d+\}/.test(key))
  .sort((a, b) => b.length - a.length)
  .map((key) => {
    const indices: number[] = [];
    let source = '',
      at = 0;
    for (const match of key.matchAll(/\{(\d+)\}/g)) {
      source += key.slice(at, match.index).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([\\s\\S]*?)';
      indices.push(Number(match[1]));
      at = match.index! + match[0].length;
    }
    source += key.slice(at).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return { key, indices, pattern: new RegExp(`^${source}$`) };
  });
const format = (value: string, params: unknown[]) =>
  value.replace(/\{(\d+)\}/g, (_, index) => String(params[Number(index)] ?? ''));
export function t<T>(value: T): T;
export function t(value: string, params: unknown[]): string;
export function t(value: unknown, params?: unknown[]): unknown {
  if (typeof value !== 'string') return value;
  if (params) return format(locale === 'en-US' ? entries[value] || value : value, params);
  if (locale === 'zh-CN') return value;
  if (Object.hasOwn(entries, value)) return entries[value];
  const found = cache.get(value);
  if (found !== undefined) return found;
  for (const row of patterns) {
    const match = row.pattern.exec(value);
    if (match) {
      const args: unknown[] = [];
      row.indices.forEach((index, at) => {
        args[index] = match[at + 1];
      });
      const result = format(entries[row.key], args);
      cache.set(value, result);
      if (cache.size > 1000) cache.delete(cache.keys().next().value!);
      return result;
    }
  }
  return value;
}
export function setLocale(value: Locale) {
  if (!['zh-CN', 'en-US'].includes(value)) return;
  locale = value;
  try {
    localStorage.setItem('stordock-locale', value);
  } catch {}
  if (typeof document !== 'undefined') document.documentElement.lang = value;
  listeners.forEach((listener) => listener());
}
export function getLocale() {
  return locale;
}
export function useLocale() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getLocale,
    getLocale,
  );
}
