import { t as i18nText } from '../i18n/index';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Copy,
  Download,
  Eye,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { storage } from '../lib/storage';
import { dateLabel, formatBytes, sortObjects } from '../lib/objects';
import { tabLabel, type WorkspaceTab } from '../lib/workspace';
import type { Connection, Preview, StorageObject } from '../types';
import { ObjectIcon } from './ObjectIcon';
import { PreviewPanel } from './PreviewPanel';
import { Modal } from './Modal';
import { useVirtualizer } from '@tanstack/react-virtual';
export const objectDragType = 'application/x-stordock-objects';
export type ObjectDragSource = {
  connectionId: string;
  bucket: string;
  objects: StorageObject[];
};
export function SplitPane({
  tab,
  tabs,
  connections,
  revision,
  focused,
  compact = false,
  onActivate,
  onFocus,
  onClose,
  onUpdate,
  onDragStart,
  onDrop,
  onOperation,
  onError,
}: {
  tab: WorkspaceTab;
  tabs: WorkspaceTab[];
  connections: Connection[];
  revision: number;
  focused?: boolean;
  compact?: boolean;
  onActivate(id: string): void;
  onFocus(): void;
  onClose(): void;
  onUpdate(patch: Partial<WorkspaceTab>): void;
  onDragStart(event: DragEvent, source: ObjectDragSource): void;
  onDrop(event: DragEvent, target: WorkspaceTab, prefix: string): void;
  onOperation(source: ObjectDragSource, operation: 'copy' | 'move' | 'delete'): void;
  onError(message: string): void;
}) {
  const [listing, setListing] = useState<StorageObject[]>([]),
    [loadedKey, setLoadedKey] = useState(''),
    [cursor, setCursor] = useState<string>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [refresh, setRefresh] = useState(0),
    [dropActive, setDropActive] = useState(false);
  const [path, setPath] = useState(tab.prefix),
    [previewObject, setPreviewObject] = useState<StorageObject>(),
    [preview, setPreview] = useState<Preview>(),
    [previewError, setPreviewError] = useState('');
  const request = useRef(0),
    scrollPositions = useRef(new Map<string, number>()),
    list = useRef<HTMLDivElement>(null),
    last = useRef('');
  const key = JSON.stringify([tab.id, tab.prefix, tab.searchQuery]);
  useEffect(() => {
    const id = ++request.current;
    setBusy(true);
    setError('');
    setListing([]);
    setCursor(undefined);
    setPath(tab.prefix);
    setPreviewObject(undefined);
    void storage
      .list({
        connectionId: tab.connectionId,
        bucket: tab.bucket,
        prefix: tab.prefix,
      })
      .then((result) => {
        if (request.current === id) {
          setListing(result.objects);
          setLoadedKey(key);
          setCursor(result.cursor);
        }
      })
      .catch((error) => {
        if (request.current === id) setError(error.message);
      })
      .finally(() => {
        if (request.current === id) setBusy(false);
      });
    return () => {
      request.current++;
    };
  }, [key, revision, refresh]);
  useEffect(() => {
    let alive = true;
    setPreview(undefined);
    setPreviewError('');
    if (previewObject)
      void storage
        .preview(tab.connectionId, tab.bucket, previewObject)
        .then((result) => {
          if (alive) setPreview(result);
        })
        .catch((error) => {
          if (alive) setPreviewError(error.message);
        });
    return () => {
      alive = false;
    };
  }, [previewObject, tab.connectionId, tab.bucket]);
  const items = useMemo(
    () =>
      sortObjects(
        (loadedKey === key ? listing : []).filter(
          (object) =>
            !tab.query.trim() || object.name.toLowerCase().includes(tab.query.trim().toLowerCase()),
        ),
        tab.sort.field,
        tab.sort.ascending,
      ),
    [listing, tab.query, tab.sort, loadedKey, key],
  );
  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => list.current,
    estimateSize: () => (compact ? 29 : 35),
    overscan: 8,
    getItemKey: (index) => items[index].key,
  });
  useLayoutEffect(() => {
    if (!busy && loadedKey === key && list.current)
      list.current.scrollTop = scrollPositions.current.get(key) || 0;
  }, [key, busy, loadedKey]);
  useEffect(() => {
    if (busy || loadedKey !== key) return;
    const keys = new Set(items.map((item) => item.key));
    if (tab.selection.some((key) => !keys.has(key)))
      onUpdate({
        selection: tab.selection.filter((key) => keys.has(key)),
      });
  }, [items, busy, loadedKey, key, tab.selection]);
  const selectedKeys = useMemo(() => new Set(tab.selection), [tab.selection]);
  const selected = items.filter((object) => selectedKeys.has(object.key));
  const allChecked = items.length > 0 && items.every((item) => selectedKeys.has(item.key));
  const source = (objects = selected): ObjectDragSource => ({
    connectionId: tab.connectionId,
    bucket: tab.bucket,
    objects,
  });
  function changeSort(field: WorkspaceTab['sort']['field']) {
    onUpdate({
      sort: {
        field,
        ascending: tab.sort.field === field ? !tab.sort.ascending : true,
      },
    });
  }
  function navigate(prefix: string) {
    if (
      prefix &&
      (!prefix.endsWith('/') ||
        prefix.startsWith('/') ||
        /[\\\x00-\x1f]/.test(prefix) ||
        prefix.split('/').some((part) => part === '.' || part === '..'))
    ) {
      onError('目录路径无效');
      return;
    }
    onUpdate({
      prefix,
      query: '',
      searchQuery: '',
      selection: [],
      anchor: '',
      history: [...tab.history.slice(0, tab.position + 1), prefix],
      position: tab.position + 1,
    });
    list.current?.scrollTo({
      top: 0,
    });
  }
  function select(
    object: StorageObject,
    event: {
      ctrlKey: boolean;
      metaKey: boolean;
      shiftKey: boolean;
    },
  ) {
    let keys = [object.key];
    if (event.shiftKey && tab.anchor) {
      const a = items.findIndex((item) => item.key === tab.anchor),
        b = items.indexOf(object);
      if (a >= 0) keys = items.slice(Math.min(a, b), Math.max(a, b) + 1).map((item) => item.key);
    }
    if (event.ctrlKey || event.metaKey) {
      const next = new Set(tab.selection);
      if (event.shiftKey) keys.forEach((key) => next.add(key));
      else next.has(object.key) ? next.delete(object.key) : next.add(object.key);
      keys = [...next];
    }
    last.current = object.key;
    onUpdate({
      selection: keys,
      anchor: event.shiftKey ? tab.anchor : object.key,
    });
  }
  async function more() {
    if (!cursor || busy) return;
    const id = request.current;
    setBusy(true);
    try {
      const result = await storage.list({
        connectionId: tab.connectionId,
        bucket: tab.bucket,
        prefix: tab.prefix,
        cursor,
      });
      if (request.current === id) {
        setListing((previous) => [
          ...new Map([...previous, ...result.objects].map((item) => [item.key, item])).values(),
        ]);
        setCursor(result.cursor);
      }
    } catch (error) {
      if (request.current === id) setError(error instanceof Error ? error.message : '读取失败');
    } finally {
      if (request.current === id) setBusy(false);
    }
  }
  return (
    <section
      className={`split-pane ${focused ? 'is-focused' : ''} ${dropActive ? 'is-drop-target' : ''}`}
      aria-label={i18nText('右侧面板')}
      onPointerDownCapture={onFocus}
      onFocusCapture={onFocus}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(objectDragType)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = event.shiftKey ? 'move' : 'copy';
          if (!dropActive) setDropActive(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropActive(false);
      }}
      onDrop={(event) => {
        setDropActive(false);
        if (event.dataTransfer.types.includes(objectDragType)) {
          event.preventDefault();
          onFocus();
          const folder = (event.target as HTMLElement).closest<HTMLElement>('[data-folder-key]');
          onDrop(event, tab, folder?.dataset.folderKey || tab.prefix);
        }
      }}
    >
      <div className="path-toolbar split-navigation">
        <div className="history-buttons">
          <button
            className="icon-button"
            aria-label={i18nText('右侧后退')}
            disabled={!tab.position}
            onClick={() =>
              onUpdate({
                prefix: tab.history[tab.position - 1],
                position: tab.position - 1,
                selection: [],
                query: '',
                searchQuery: '',
              })
            }
          >
            <ArrowLeft size={15} />
          </button>
          <button
            className="icon-button"
            aria-label={i18nText('右侧前进')}
            disabled={tab.position >= tab.history.length - 1}
            onClick={() =>
              onUpdate({
                prefix: tab.history[tab.position + 1],
                position: tab.position + 1,
                selection: [],
                query: '',
                searchQuery: '',
              })
            }
          >
            <ArrowRight size={15} />
          </button>
          <button
            className="icon-button"
            aria-label={i18nText('右侧上一级')}
            disabled={!tab.prefix}
            onClick={() => navigate(tab.prefix.replace(/[^/]+\/$/, ''))}
          >
            <ArrowUp size={15} />
          </button>
        </div>
        <select
          className="split-tab-select"
          aria-label={i18nText('右侧面板标签')}
          value={tab.id}
          onChange={(event) => onActivate(event.target.value)}
        >
          {tabs.map((item) => (
            <option key={item.id} value={item.id}>
              {tabLabel(item)}
            </option>
          ))}
        </select>
        <form
          className="split-path-form"
          onSubmit={(event) => {
            event.preventDefault();
            navigate(path && !path.endsWith('/') ? `${path}/` : path);
          }}
        >
          <input
            aria-label={i18nText('右侧目录路径')}
            value={path}
            placeholder={`${tab.bucket}/`}
            onChange={(event) => setPath(event.target.value)}
          />
        </form>
        <button
          className="icon-button"
          aria-label={i18nText('刷新右侧文件')}
          title={i18nText('刷新')}
          onClick={() => setRefresh((value) => value + 1)}
        >
          <RefreshCw size={15} className={busy ? 'spin' : ''} />
        </button>
        <button
          className="icon-button"
          aria-label={i18nText('关闭分屏')}
          title={i18nText('关闭分屏')}
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>
      <div className="file-toolbar split-actions">
        <div className="split-actions-left">
          <span className="pane-pill">R</span>
          <button
            className="icon-button"
            aria-label={i18nText('复制右侧所选对象')}
            title={i18nText('复制到…')}
            disabled={!selected.length}
            onClick={() => onOperation(source(), 'copy')}
          >
            <Copy size={14} />
          </button>
          <button
            className="icon-button"
            aria-label={i18nText('下载右侧所选对象')}
            title={i18nText('下载所选')}
            disabled={!selected.length}
            onClick={() =>
              void storage
                .download(tab.connectionId, tab.bucket, selected)
                .catch((error) => onError(error.message))
            }
          >
            <Download size={14} />
          </button>
          <button
            className="icon-button"
            aria-label={i18nText('预览右侧文件')}
            title={i18nText('预览文件')}
            disabled={selected.length !== 1 || selected[0].kind !== 'file'}
            onClick={() => setPreviewObject(selected[0])}
          >
            <Eye size={14} />
          </button>
          {selected.length > 0 && (
            <small className="split-selection-count">
              {i18nText('已选 ')}
              {selected.length}
            </small>
          )}
        </div>
        <label className="file-search split-search-box">
          <Search size={13} />
          <input
            aria-label={i18nText('筛选右侧文件')}
            placeholder={i18nText('筛选已加载列表…')}
            value={tab.query}
            onChange={(event) =>
              onUpdate({
                query: event.target.value,
                selection: [],
              })
            }
          />
          {tab.query && (
            <button
              type="button"
              aria-label={i18nText('清除搜索')}
              onClick={() => onUpdate({ query: '', selection: [] })}
            >
              <X size={12} />
            </button>
          )}
        </label>
      </div>
      {error && (
        <p className="inline-error split-error" role="alert">
          {i18nText(error)}
        </p>
      )}
      <div className="split-table-header">
        <span className="split-col-check">
          <input
            type="checkbox"
            aria-label={i18nText('全选右侧已加载项目')}
            checked={allChecked}
            disabled={!items.length}
            onChange={() =>
              onUpdate({
                selection: allChecked ? [] : items.map((item) => item.key),
              })
            }
          />
        </span>
        <button type="button" className="split-col-name" onClick={() => changeSort('name')}>
          {i18nText('文件名称')}
          {tab.sort.field === 'name' &&
            (tab.sort.ascending ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
        </button>
        <button type="button" className="split-col-size" onClick={() => changeSort('size')}>
          {i18nText('大小')}
          {tab.sort.field === 'size' &&
            (tab.sort.ascending ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
        </button>
        <button type="button" className="split-col-date" onClick={() => changeSort('lastModified')}>
          {i18nText('修改时间')}
          {tab.sort.field === 'lastModified' &&
            (tab.sort.ascending ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
        </button>
      </div>
      <div
        className="split-list"
        tabIndex={0}
        ref={list}
        aria-label={i18nText('右侧文件列表')}
        onScroll={(event) => {
          if (!busy && loadedKey === key)
            scrollPositions.current.set(key, event.currentTarget.scrollTop);
        }}
        onKeyDown={(event) => {
          if ((event.target as HTMLElement).closest('input')) return;
          if ((event.ctrlKey || event.metaKey) && event.key === 'a') {
            event.preventDefault();
            event.stopPropagation();
            onUpdate({
              selection: items.map((item) => item.key),
            });
          } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && items.length) {
            event.preventDefault();
            event.stopPropagation();
            const at = items.findIndex((item) => item.key === (last.current || tab.anchor));
            const index =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? items.length - 1
                  : Math.max(
                      0,
                      Math.min(items.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)),
                    );
            select(items[index], event);
            virtual.scrollToIndex(index, {
              align: 'auto',
            });
          } else if (event.key === 'Enter' && selected.length === 1) {
            event.preventDefault();
            event.stopPropagation();
            selected[0].kind === 'folder'
              ? navigate(selected[0].key)
              : setPreviewObject(selected[0]);
          }
        }}
      >
        <div
          style={{
            height: virtual.getTotalSize(),
            position: 'relative',
          }}
        >
          {virtual.getVirtualItems().map((row) => {
            const object = items[row.index];
            return (
              <div
                key={object.key}
                data-object-key={object.key}
                data-folder-key={object.kind === 'folder' ? object.key : undefined}
                className={`split-file-row ${selectedKeys.has(object.key) ? 'selected' : ''}`}
                aria-selected={selectedKeys.has(object.key)}
                style={{
                  position: 'absolute',
                  top: row.start,
                  height: row.size,
                  width: '100%',
                }}
                draggable
                onDragStart={(event) =>
                  onDragStart(event, source(selectedKeys.has(object.key) ? selected : [object]))
                }
                onClick={(event) => select(object, event)}
                onDoubleClick={() =>
                  object.kind === 'folder' ? navigate(object.key) : setPreviewObject(object)
                }
              >
                <span className="split-col-check">
                  <input
                    type="checkbox"
                    aria-label={i18nText('右侧选择 {0}', [object.name])}
                    checked={selectedKeys.has(object.key)}
                    onClick={(event) => event.stopPropagation()}
                    onChange={() =>
                      select(object, {
                        ctrlKey: true,
                        metaKey: false,
                        shiftKey: false,
                      })
                    }
                  />
                </span>
                <span className="split-col-name">
                  <ObjectIcon object={object} />
                  <button
                    draggable
                    title={object.key}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.stopPropagation();
                        object.kind === 'folder' ? navigate(object.key) : setPreviewObject(object);
                      }
                    }}
                  >
                    {object.name}
                  </button>
                </span>
                <small className="split-col-size">
                  {object.kind === 'folder' ? '—' : formatBytes(object.size)}
                </small>
                <small className="split-col-date">{dateLabel(object.lastModified)}</small>
              </div>
            );
          })}
        </div>
        {!busy && !items.length && (
          <p className="selection-note split-empty">
            {i18nText('此目录没有匹配项目。可从左侧拖入对象，Shift 拖放为移动。')}
          </p>
        )}
        {busy && (
          <p className="selection-note split-empty" role="status">
            {i18nText('正在读取…')}
          </p>
        )}
        {cursor && (
          <div className="load-more">
            <button className="button secondary" disabled={busy} onClick={() => void more()}>
              {i18nText('加载右侧更多对象')}
            </button>
          </div>
        )}
      </div>
      <div className="list-footer split-footer">
        <span>
          {tab.bucket}/{tab.prefix} · {items.length}
          {i18nText(' 项 · 已选 ')}
          {selected.length}
          {i18nText(' 项')}
        </span>
        <span>{i18nText('拖入复制 · Shift 拖入移动')}</span>
      </div>
      {previewObject && loadedKey === key && (
        <Modal title={i18nText('右侧文件预览')} onClose={() => setPreviewObject(undefined)} wide>
          <div className="split-preview-modal">
            <PreviewPanel
              object={previewObject}
              selection={[previewObject]}
              preview={preview}
              loading={!preview && !previewError}
              error={previewError}
              onClose={() => setPreviewObject(undefined)}
              onDownload={() =>
                void storage
                  .download(tab.connectionId, tab.bucket, [previewObject])
                  .catch((error) => onError(error.message))
              }
              bucket={tab.bucket}
              connection={connections.find((item) => item.id === tab.connectionId)}
              region={tab.region}
              downloadBusy={false}
              onRetry={() =>
                setPreviewObject({
                  ...previewObject,
                })
              }
              onCopyError={() => onError('复制失败')}
              previewVersion={0}
              revision={revision}
              onChanged={() => setRefresh((value) => value + 1)}
            />
          </div>
        </Modal>
      )}
    </section>
  );
}
