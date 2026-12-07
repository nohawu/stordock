import { validFilters, type ObjectFilters } from './filters';
import type { StorageObject } from '../types';
export const objectDragType = 'application/x-stordock-objects';
export type ObjectDragSource = {
  connectionId: string;
  bucket: string;
  objects: StorageObject[];
};
export type WorkspaceTab = {
  id: string;
  connectionId: string;
  bucket: string;
  region: string;
  prefix: string;
  query: string;
  searchMode: 'loaded' | 'recursive' | 'bucket' | 'prefix';
  advanced?: ObjectFilters;
  searchQuery: string;
  filter: string;
  sort: { field: 'name' | 'size' | 'lastModified'; ascending: boolean };
  selection: string[];
  anchor: string;
  scrollTop: number;
  history: string[];
  position: number;
};
export type Bookmark = {
  connectionId: string;
  bucket: string;
  region: string;
  prefix: string;
  name: string;
};
const text = (value: unknown, max = 1024): value is string =>
  typeof value === 'string' && value.length <= max && !/[\x00-\x1f]/.test(value);
export function newTabId() {
  return crypto.randomUUID();
}
export function duplicateTab(tab: WorkspaceTab): WorkspaceTab {
  return {
    ...tab,
    id: newTabId(),
    selection: [],
    anchor: '',
    scrollTop: 0,
    history: [tab.prefix],
    position: 0,
  };
}
export function tabLabel(tab: WorkspaceTab) {
  const leaf = tab.prefix.split('/').filter(Boolean).at(-1);
  return leaf ? `${tab.bucket} / ${leaf}` : tab.bucket;
}
const defaultSort: WorkspaceTab['sort'] = { field: 'name', ascending: true };
export function readWorkspace(fallback?: WorkspaceTab): {
  tabs: WorkspaceTab[];
  activeId: string;
  bookmarks: Bookmark[];
  rightId: string;
  split: boolean;
} {
  const empty = fallback
    ? { tabs: [fallback], activeId: fallback.id, bookmarks: [], rightId: '', split: false }
    : { tabs: [], activeId: '', bookmarks: [], rightId: '', split: false };
  try {
    const v2 = localStorage.getItem('stordock-workspace-v2');
    const raw = v2 || localStorage.getItem('stordock-workspace-v1');
    if (!raw || raw.length > 262144) return empty;
    const saved = JSON.parse(raw);
    const tabs: WorkspaceTab[] = (Array.isArray(saved.tabs) ? saved.tabs : [])
      .slice(0, 30)
      .filter(
        (item: WorkspaceTab) =>
          item &&
          text(item.connectionId, 100) &&
          item.connectionId !== 'demo-studio' &&
          text(item.bucket, 63) &&
          text(item.region, 100) &&
          text(item.prefix) &&
          (!item.prefix || item.prefix.endsWith('/')),
      )
      .map((item: WorkspaceTab) => ({
        id: v2 && text(item.id, 100) && /^[\da-f-]{36}$/i.test(item.id) ? item.id : newTabId(),
        connectionId: item.connectionId,
        bucket: item.bucket,
        region: item.region,
        prefix: item.prefix,
        query: text(item.query, 200) ? item.query : '',
        searchMode:
          item.searchMode === 'recursive' ||
          item.searchMode === 'bucket' ||
          item.searchMode === 'prefix'
            ? item.searchMode
            : 'loaded',
        searchQuery: text(item.searchQuery, 200) ? item.searchQuery : '',
        advanced: validFilters(item.advanced),
        filter: ['all', 'image', 'document', 'folder'].includes(item.filter) ? item.filter : 'all',
        sort:
          item.sort && ['name', 'size', 'lastModified'].includes(item.sort.field)
            ? { field: item.sort.field, ascending: item.sort.ascending !== false }
            : (fallback?.sort ?? defaultSort),
        history: [item.prefix],
        position: 0,
        selection: [],
        anchor: '',
        scrollTop: 0,
      }));
    const unique = [...new Map(tabs.map((item) => [item.id, item])).values()];
    const bookmarks = (Array.isArray(saved.bookmarks) ? saved.bookmarks : [])
      .slice(0, 100)
      .filter(
        (item: Bookmark) =>
          item &&
          text(item.connectionId, 100) &&
          item.connectionId !== 'demo-studio' &&
          text(item.bucket, 63) &&
          text(item.region, 100) &&
          text(item.prefix) &&
          (!item.prefix || item.prefix.endsWith('/')) &&
          text(item.name, 200),
      );
    return {
      tabs: unique.length ? unique : fallback ? [fallback] : [],
      activeId:
        unique.find((tab) =>
          v2 ? tab.id === saved.activeId : `${tab.connectionId}/${tab.bucket}` === saved.activeId,
        )?.id ||
        unique[0]?.id ||
        fallback?.id ||
        '',
      bookmarks,
      rightId: unique.find((tab) => tab.id === saved.rightId)?.id || '',
      split: saved.split === true && unique.some((tab) => tab.id === saved.rightId),
    };
  } catch {
    return empty;
  }
}
export function saveWorkspace(
  tabs: WorkspaceTab[],
  activeId: string,
  bookmarks: Bookmark[],
  rightId = '',
  split = false,
) {
  try {
    localStorage.setItem(
      'stordock-workspace-v2',
      JSON.stringify({
        tabs: tabs
          .slice(0, 30)
          .map(({ selection, anchor, scrollTop, history, position, ...tab }) => tab),
        activeId,
        bookmarks: bookmarks.slice(0, 100),
        rightId,
        split,
      }),
    );
  } catch {
    /* Browsing remains available if local preferences cannot be saved. */
  }
}
