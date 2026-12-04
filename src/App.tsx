import { t as i18nText } from './i18n/index';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type CSSProperties,
  type DragEvent,
} from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  Database,
  Download,
  FilePlus,
  Files,
  FolderOpen,
  FolderPlus,
  FolderUp,
  PanelLeftClose,
  PanelLeftOpen,
  Monitor,
  HardDrive,
  HelpCircle,
  LayoutGrid,
  List,
  Loader2,
  MoreHorizontal,
  Moon,
  Pencil,
  Sun,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
  Link,
  Star,
  FolderSync,
  Import,
  Columns2,
} from 'lucide-react';
import type {
  Bucket,
  Connection,
  ConnectionInput,
  Preview,
  StorageObject,
  Transfer,
  UploadItem,
  ConflictPolicy,
  ObjectOperation,
  UploadDefaults,
} from './types';
import { storage } from './lib/storage';
import { demoConnection, demoThumbnail, DEMO_ID } from './lib/demo';
import {
  dateLabel,
  folderNameError,
  formatBytes,
  objectType,
  sortObjects,
  storageClassLabel,
} from './lib/objects';
import { objectAddress, markdownLink } from './lib/addresses';
import { readLayout, fitLayout, defaultLayout } from './lib/layout';
import { ResizeHandle } from './components/ResizeHandle';
import { BucketDialog } from './components/BucketDialog';
import { BucketSettingsDialog } from './components/BucketSettingsDialog';
import { Thumbnail } from './components/Thumbnail';
import { ConnectionDialog } from './components/ConnectionDialog';
import { Modal } from './components/Modal';
import { ObjectIcon } from './components/ObjectIcon';
import { PreviewPanel } from './components/PreviewPanel';
import { Transfers } from './components/Transfers';
import { OperationDialog, type OperationContext } from './components/OperationDialog';
import { UploadDialog, type UploadContext } from './components/UploadDialog';
import { isActiveTransfer } from './lib/transfers';
import { readDroppedItems } from './lib/drop';
import { DirectoryTree } from './components/DirectoryTree';
import { copyText } from './lib/clipboard';
import { ShareDialog, type ShareContext } from './components/ShareDialog';
import { ObjectToolsDialog } from './components/ObjectToolsDialog';
import { SyncDialog } from './components/SyncDialog';
import { ConnectionToolsDialog } from './components/ConnectionToolsDialog';
import { SettingsDialog } from './components/SettingsDialog';
import {
  readWorkspace,
  saveWorkspace,
  newTabId,
  duplicateTab,
  tabLabel,
  type WorkspaceTab,
  type Bookmark,
} from './lib/workspace';
import { SplitPane, objectDragType, type ObjectDragSource } from './components/SplitPane';
import { useVirtualizer } from '@tanstack/react-virtual';
import { matchesFilters } from './lib/filters';
import { ActiveFilterBar, AdvancedFilters } from './components/AdvancedFilters';
import {
  ColumnsControl,
  ColumnResize,
  readColumns,
  type ColumnId,
} from './components/ColumnsControl';
import { NewFileDialog } from './components/NewFileDialog';
import { BatchEditDialog } from './components/BatchEditDialog';
import { useLocale, setLocale } from './i18n';
const initialTab: WorkspaceTab = {
  id: newTabId(),
  connectionId: DEMO_ID,
  bucket: 'studio-assets',
  region: 'cn-hangzhou',
  prefix: '',
  query: '',
  searchMode: 'loaded',
  searchQuery: '',
  filter: 'all',
  sort: {
    field: 'name',
    ascending: true,
  },
  selection: [],
  anchor: '',
  scrollTop: 0,
  history: [''],
  position: 0,
};
const errorMessage = (e: unknown) =>
  e instanceof Error
    ? e.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
    : '操作失败，请重试';
export default function App() {
  useLocale();
  useEffect(() => {
    if (window.ossDesk?.feature)
      void storage
        .feature<{
          locale: 'zh-CN' | 'en-US';
        }>('settings:preferences')
        .then((value) => setLocale(value.locale))
        .catch(() => {});
  }, []);
  const [connections, setConnections] = useState<Connection[]>([demoConnection]);
  const [bucketMap, setBucketMap] = useState<Record<string, Bucket[]>>({});
  const [expanded, setExpanded] = useState(new Set([DEMO_ID]));
  const [bucketLoading, setBucketLoading] = useState<string>();
  const [connectionQuery, setConnectionQuery] = useState('');
  const [restored] = useState(() => readWorkspace(initialTab));
  const [tabs, setTabs] = useState<WorkspaceTab[]>(restored.tabs);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>(restored.bookmarks);
  const [activeId, setActiveId] = useState(restored.activeId);
  const [rightId, setRightId] = useState(restored.rightId);
  const [split, setSplit] = useState(restored.split);
  const [splitRatio, setSplitRatio] = useState(() => {
    const saved = Number(localStorage.getItem('stordock-split-ratio'));
    return Number.isFinite(saved) && saved >= 30 && saved <= 70 ? saved : 50;
  });
  const [focusedPane, setFocusedPane] = useState<'left' | 'right'>('left');
  const [tabMenu, setTabMenu] = useState<{ id: string; x: number; y: number }>();
  const [copySubmenu, setCopySubmenu] = useState(false);
  const [submenuFlip, setSubmenuFlip] = useState<{ left: boolean; up: boolean }>({
    left: false,
    up: false,
  });
  const submenuWrapRef = useRef<HTMLDivElement>(null);
  const tabMenuRef = useRef<HTMLDivElement>(null);
  const splitWorkspaceRef = useRef<HTMLDivElement>(null);
  const [newTabMode, setNewTabMode] = useState(false);
  const objectDrag = useRef<
    | {
        token: string;
        source: ObjectDragSource;
      }
    | undefined
  >(undefined);
  const [page, setPage] = useState<'files' | 'transfers'>('files');
  const [objects, setObjects] = useState<StorageObject[]>([]);
  const [objectsKey, setObjectsKey] = useState('');
  const [cursor, setCursor] = useState<string>();
  const [scanned, setScanned] = useState(0);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [listError, setListError] = useState('');
  const [revision, setRevision] = useState(0);
  const [inspector, setInspector] = useState(
    () => localStorage.getItem('ossdesk-inspector') !== 'false',
  );
  const [preview, setPreview] = useState<Preview>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [layout, setLayout] = useState<'list' | 'grid'>(() =>
    localStorage.getItem('ossdesk-layout') === 'grid' ? 'grid' : 'list',
  );
  const [previewRevision, setPreviewRevision] = useState(0);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [pathEditing, setPathEditing] = useState(false);
  const [pathDraft, setPathDraft] = useState('');
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    object?: StorageObject;
  }>();
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [modal, setModal] = useState<
    | 'connection'
    | 'folder'
    | 'settings'
    | 'help'
    | 'command'
    | 'object-tools'
    | 'sync'
    | 'connections-tools'
    | 'new-file'
    | 'batch-edit'
    | null
  >(null);
  const [folderName, setFolderName] = useState('');
  const [folderError, setFolderError] = useState('');
  const [folderBusy, setFolderBusy] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [editConnection, setEditConnection] = useState<Connection>();
  const [connectionDraft, setConnectionDraft] = useState<Partial<ConnectionInput>>();
  const [operationContext, setOperationContext] = useState<OperationContext>();
  const [pendingUpload, setPendingUpload] = useState<UploadContext>();
  const [shareContext, setShareContext] = useState<ShareContext>();
  const [dragging, setDragging] = useState(false);
  const [toast, setToast] = useState<{
    text: string;
    error?: boolean;
    transfers?: boolean;
  }>();
  const [commandQuery, setCommandQuery] = useState('');
  const [commandLoading, setCommandLoading] = useState(false);
  const [commandErrors, setCommandErrors] = useState<string[]>([]);
  const [layoutPrefs, setLayoutPrefs] = useState(readLayout);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  const [objectClipboard, setObjectClipboard] = useState<{
    mode: 'copy' | 'move';
    connectionId: string;
    bucket: string;
    objects: StorageObject[];
  }>();
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>(() => {
    const value = localStorage.getItem('ossdesk-theme');
    return value === 'dark' || value === 'system' ? value : 'light';
  });
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  );
  const resolvedTheme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
  const [compact, setCompact] = useState(() => localStorage.getItem('ossdesk-compact') === 'true');
  const [autoLoad, setAutoLoad] = useState(
    () => localStorage.getItem('stordock-auto-load') === 'true',
  );
  const [columns, setColumns] = useState(readColumns);
  const [listWidth, setListWidth] = useState(900);
  useEffect(() => {
    localStorage.setItem('stordock-columns', JSON.stringify(columns));
  }, [columns]);
  useEffect(() => {
    localStorage.setItem('stordock-auto-load', String(autoLoad));
  }, [autoLoad]);
  const [removeId, setRemoveId] = useState<string>();
  const [connectionMenu, setConnectionMenu] = useState<string>();
  const [bucketContext, setBucketContext] = useState<{
    connection: Connection;
    bucket?: string;
  }>();
  const inputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const pathRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuOrigin = useRef<HTMLElement | null>(null);
  const selectionCursor = useRef('');
  const selectionRef = useRef<HTMLInputElement>(null);
  const scrollPositions = useRef(new Map<string, number>());
  const listCache = useRef(
    new Map<
      string,
      {
        objects: StorageObject[];
        cursor?: string;
        scanned: number;
        revision: number;
      }
    >(),
  );
  const uploadRunning = useRef(false);
  const pasteRunning = useRef(false);
  const requestId = useRef(0);
  const dragDepth = useRef(0);
  const current = tabs.find((t) => t.id === activeId);
  const checked = useMemo(() => new Set(current?.selection || []), [current?.selection]);
  const selected = checked.size === 1 ? [...checked][0] : '';
  const filter = current?.filter || 'all';
  const sort = current?.sort || initialTab.sort;
  const listKey = current
    ? JSON.stringify([current.id, current.prefix, current.searchQuery, current.searchMode])
    : '';
  const connection = connections.find((c) => c.id === current?.connectionId);
  const isDemo = current?.connectionId === DEMO_ID;
  const selectedObject =
    objectsKey === listKey
      ? objects.find((o) => o.key === selected && o.kind === 'file')
      : undefined;
  const running = transfers.filter(isActiveTransfer).length;
  const failed = transfers.filter((t) => t.status === 'failed').length;
  const activeTransfers = transfers.filter(isActiveTransfer);
  const activeBytes = activeTransfers.reduce((sum, t) => sum + t.size, 0);
  const transferProgress = activeBytes
    ? Math.round(activeTransfers.reduce((sum, t) => sum + t.size * t.progress, 0) / activeBytes)
    : Math.round(activeTransfers.reduce((sum, t) => sum + t.progress, 0) / (running || 1));
  const notify = useCallback(
    (text: string, error = false) =>
      setToast({
        text,
        error,
      }),
    [],
  );
  useEffect(() => {
    const h = setTimeout(() => setToast(undefined), 5000);
    return () => clearTimeout(h);
  }, [toast]);
  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    localStorage.setItem('ossdesk-theme', theme);
    void window.ossDesk?.setAppearance?.(theme).catch(() => {});
  }, [theme, resolvedTheme]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemDark(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    localStorage.setItem('stordock-layout-prefs-v1', JSON.stringify(layoutPrefs));
  }, [layoutPrefs]);
  useEffect(() => {
    const resize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    if (modal !== 'command') return;
    let alive = true;
    const missing = connections.filter((item) => !bucketMap[item.id]);
    setCommandLoading(missing.length > 0);
    setCommandErrors([]);
    void Promise.allSettled(
      missing.map(async (item) => {
        try {
          const buckets = await storage.buckets(item.id);
          if (alive)
            setBucketMap((previous) => ({
              ...previous,
              [item.id]: buckets,
            }));
        } catch (error) {
          if (alive)
            setCommandErrors((previous) => [...previous, `${item.name}：${errorMessage(error)}`]);
        }
      }),
    ).then(() => {
      if (alive) setCommandLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [modal, connections]);
  useEffect(() => {
    localStorage.setItem('ossdesk-layout', layout);
  }, [layout]);
  useEffect(() => {
    localStorage.setItem('ossdesk-compact', String(compact));
  }, [compact]);
  useEffect(() => {
    localStorage.setItem('ossdesk-inspector', String(inspector));
  }, [inspector]);
  useEffect(() => {
    if (!tabs.some((tab) => tab.id === activeId)) setActiveId(tabs[0]?.id || '');
  }, [tabs, activeId]);
  useEffect(() => {
    saveWorkspace(tabs, activeId, bookmarks, rightId, split);
  }, [tabs, activeId, bookmarks, rightId, split]);
  useEffect(() => {
    if (split && !tabs.some((tab) => tab.id === rightId && tab.id !== activeId)) {
      const candidate = tabs.find((tab) => tab.id !== activeId);
      if (candidate) setRightId(candidate.id);
      else setSplit(false);
    }
  }, [tabs, activeId, rightId, split]);
  useEffect(() => {
    let alive = true;
    storage
      .connections()
      .then((c) => {
        if (alive) {
          setConnections(c);
          const ids = new Set(c.map((item) => item.id));
          setTabs((previous) => {
            const available = previous.filter((tab) => ids.has(tab.connectionId));
            return available.length ? available : [initialTab];
          });
          setBookmarks((previous) => previous.filter((item) => ids.has(item.connectionId)));
          const restoredIds = [
            ...new Set(readWorkspace(initialTab).tabs.map((tab) => tab.connectionId)),
          ].filter((id) => id !== DEMO_ID && ids.has(id));
          void Promise.allSettled(
            restoredIds.map(async (id) => {
              const buckets = await storage.buckets(id);
              if (alive)
                setBucketMap((previous) => ({
                  ...previous,
                  [id]: buckets,
                }));
            }),
          ).then(() => {
            if (alive && restoredIds.length) setRevision((value) => value + 1);
          });
        }
      })
      .catch((e) => notify(errorMessage(e), true));
    storage.buckets(DEMO_ID).then((b) => {
      if (alive)
        setBucketMap((m) => ({
          ...m,
          [DEMO_ID]: b,
        }));
    });
    return () => {
      alive = false;
    };
  }, [notify]);
  useEffect(() => {
    let alive = true;
    const off = storage.onTransfer((t) => {
      setTransfers((prev) => {
        const index = prev.findIndex((p) => p.id === t.id);
        if (index < 0) {
          let ended = 0;
          return [t, ...prev].filter(
            (item) => isActiveTransfer(item) || item.status === 'paused' || ++ended <= 200,
          );
        }
        const next = [...prev];
        next[index] = t;
        return next;
      });
    });
    void storage
      .listTransfers()
      .then((saved) => {
        if (alive)
          setTransfers((previous) =>
            [...new Map([...saved, ...previous].map((task) => [task.id, task])).values()].sort(
              (a, b) => b.startedAt - a.startedAt,
            ),
          );
      })
      .catch((error) => notify(errorMessage(error), true));
    return () => {
      alive = false;
      off();
    };
  }, [notify]);
  useEffect(() => {
    const id = ++requestId.current;
    setContextMenu(undefined);
    setPathEditing(false);
    setListError('');
    setCursor(undefined);
    setObjects([]);
    setScanned(0);
    setLoading(!!current);
    setMoreLoading(false);
    if (!current) {
      setLoading(false);
      return;
    }
    const cached = listCache.current.get(listKey);
    if (cached?.revision === revision) {
      setObjects(cached.objects);
      setObjectsKey(listKey);
      setCursor(cached.cursor);
      setScanned(cached.scanned);
      setLoading(false);
      return;
    }
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const result = await storage.list({
          connectionId: current.connectionId,
          bucket: current.bucket,
          prefix: current.searchQuery && current.searchMode === 'bucket' ? '' : current.prefix,
          query: current.searchQuery,
          matchMode: current.searchMode === 'prefix' ? 'prefix' : undefined,
        });
        if (alive && requestId.current === id) {
          setObjects(result.objects);
          setObjectsKey(listKey);
          setCursor(result.cursor);
          setScanned(result.scanned || 0);
          listCache.current.set(listKey, {
            ...result,
            scanned: result.scanned || 0,
            revision,
          });
        }
      } catch (e) {
        if (alive) setListError(errorMessage(e));
      } finally {
        if (alive) setLoading(false);
      }
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [listKey, revision]);
  useLayoutEffect(() => {
    if (!loading && objectsKey === listKey && listRef.current) {
      listRef.current.scrollTop = scrollPositions.current.get(listKey) ?? current?.scrollTop ?? 0;
    }
  }, [listKey, objectsKey, loading, page]);
  useEffect(() => {
    if (pathEditing) {
      pathRef.current?.focus();
      pathRef.current?.select();
    }
  }, [pathEditing]);
  useEffect(() => {
    selectionCursor.current = current?.anchor || '';
  }, [listKey]);
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!contextMenu || !menu) return;
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(contextMenu.x, window.innerWidth - bounds.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(contextMenu.y, window.innerHeight - bounds.height - 8))}px`;
  }, [contextMenu]);
  useEffect(() => {
    if (!contextMenu) {
      setCopySubmenu(false);
      return;
    }
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const dismiss = (e: Event) => {
      if (!(e.target instanceof Node) || !menuRef.current?.contains(e.target))
        setContextMenu(undefined);
    };
    document.addEventListener('pointerdown', dismiss);
    window.addEventListener('resize', dismiss);
    document.addEventListener('scroll', dismiss, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('resize', dismiss);
      document.removeEventListener('scroll', dismiss, true);
    };
  }, [contextMenu]);
  useLayoutEffect(() => {
    const menu = tabMenuRef.current;
    if (!tabMenu || !menu) return;
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(tabMenu.x, window.innerWidth - bounds.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(tabMenu.y, window.innerHeight - bounds.height - 8))}px`;
  }, [tabMenu]);
  useEffect(() => {
    if (!tabMenu) return;
    const dismiss = (e: Event) => {
      if (!(e.target instanceof Node) || !tabMenuRef.current?.contains(e.target))
        setTabMenu(undefined);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTabMenu(undefined);
    };
    document.addEventListener('pointerdown', dismiss);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', dismiss);
    };
  }, [tabMenu]);
  useEffect(() => {
    localStorage.setItem('stordock-split-ratio', String(splitRatio));
  }, [splitRatio]);
  useEffect(() => {
    let alive = true;
    setPreview(undefined);
    setPreviewError('');
    if (!selectedObject || !current || !inspector) {
      setPreviewLoading(false);
      return;
    }
    setPreviewLoading(true);
    storage
      .preview(current.connectionId, current.bucket, selectedObject)
      .then((p) => {
        if (alive) setPreview(p);
      })
      .catch((e) => {
        if (alive) setPreviewError(errorMessage(e));
      })
      .finally(() => {
        if (alive) setPreviewLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [
    selectedObject?.key,
    selectedObject?.etag,
    selectedObject?.lastModified,
    current?.connectionId,
    current?.bucket,
    inspector,
    revision,
    previewRevision,
  ]);
  const visibleObjects = useMemo(
    () =>
      sortObjects(
        objects.filter(
          (o) =>
            matchesFilters(o, current?.advanced) &&
            (current?.searchQuery ||
              current?.searchMode !== 'loaded' ||
              !current?.query.trim() ||
              o.name.toLowerCase().includes(current.query.trim().toLowerCase())) &&
            (filter === 'all' ||
              (filter === 'image'
                ? objectType(o) === 'image'
                : filter === 'document'
                  ? ['text', 'code', 'pdf'].includes(objectType(o)) && o.kind === 'file'
                  : o.kind === 'folder')),
        ),
        sort.field,
        sort.ascending,
      ),
    [
      objects,
      filter,
      sort,
      current?.query,
      current?.searchMode,
      current?.searchQuery,
      current?.advanced,
    ],
  );
  const gridColumns = Math.max(1, Math.floor((listWidth - 16) / 157));
  const virtual = useVirtualizer({
    count:
      layout === 'list' ? visibleObjects.length : Math.ceil(visibleObjects.length / gridColumns),
    getScrollElement: () => listRef.current,
    estimateSize: () => (layout === 'list' ? (compact ? 29 : 35) : 196),
    overscan: 8,
    scrollMargin: layout === 'list' ? 31 : 0,
    getItemKey: (index) => (layout === 'list' ? visibleObjects[index]?.key || index : index),
  });
  const virtualRows = virtual.getVirtualItems();
  useEffect(() => {
    const element = listRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setListWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [page, !!current]);
  useEffect(() => {
    virtual.measure();
  }, [layout, compact, gridColumns]);
  const resizeColumn = (name: ColumnId, width: number) =>
    setColumns((previous) => ({
      ...previous,
      widths: {
        ...previous.widths,
        [name]: width,
      },
    }));
  const files = objectsKey === listKey ? objects.filter((o) => o.kind === 'file') : [];
  const selectedObjects = objectsKey === listKey ? objects.filter((o) => checked.has(o.key)) : [];
  const selectedFiles = files.filter((o) => checked.has(o.key));
  const allChecked = visibleObjects.length > 0 && visibleObjects.every((o) => checked.has(o.key));
  useEffect(() => {
    if (selectionRef.current) selectionRef.current.indeterminate = checked.size > 0 && !allChecked;
  }, [checked, allChecked, layout, loading]);
  // A filter or refreshed listing must never leave invisible objects selected.
  useEffect(() => {
    if (loading || objectsKey !== listKey) return;
    const visibleKeys = new Set(visibleObjects.map((o) => o.key));
    if ([...checked].some((key) => !visibleKeys.has(key)))
      setChecked(new Set([...checked].filter((key) => visibleKeys.has(key))));
  }, [visibleObjects, loading, objectsKey, listKey]);
  function updateTab(
    patch: Partial<WorkspaceTab> | ((tab: WorkspaceTab) => Partial<WorkspaceTab>),
  ) {
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeId
          ? {
              ...t,
              ...(typeof patch === 'function' ? patch(t) : patch),
            }
          : t,
      ),
    );
  }
  function setChecked(value: Set<string> | ((previous: Set<string>) => Set<string>)) {
    updateTab((tab) => ({
      selection: [...(typeof value === 'function' ? value(new Set(tab.selection)) : value)],
    }));
  }
  function setSelected(key: string) {
    selectionCursor.current = key;
    updateTab({
      selection: key ? [key] : [],
      anchor: key,
    });
  }
  function setFilter(value: string) {
    updateTab({
      filter: value,
      selection: [],
      anchor: '',
      scrollTop: 0,
    });
    scrollPositions.current.delete(listKey);
    if (listRef.current) listRef.current.scrollTop = 0;
  }
  function setSort(value: (previous: WorkspaceTab['sort']) => WorkspaceTab['sort']) {
    updateTab((tab) => ({
      sort: value(tab.sort),
    }));
  }
  function navigate(prefix: string) {
    if (!current || (prefix === current.prefix && !current.query)) return;
    updateTab({
      prefix,
      query: '',
      searchQuery: '',
      selection: [],
      anchor: '',
      scrollTop: 0,
      history: [...current.history.slice(0, current.position + 1), prefix],
      position: current.position + 1,
    });
    setSelected('');
  }
  function goHistory(delta: number) {
    if (!current) return;
    const position = current.position + delta;
    if (position >= 0 && position < current.history.length) {
      updateTab({
        prefix: current.history[position],
        query: '',
        searchQuery: '',
        position,
        selection: [],
        anchor: '',
        scrollTop: 0,
      });
      setSelected('');
    }
  }
  function openBucket(connectionId: string, bucket: Bucket, prefix?: string) {
    const paneId = focusedPane === 'right' && split ? rightId : activeId;
    const existing =
      (!newTabMode &&
        tabs.find(
          (tab) =>
            tab.id === paneId && tab.connectionId === connectionId && tab.bucket === bucket.name,
        )) ||
      (!newTabMode &&
        tabs.find(
          (tab) =>
            tab.connectionId === connectionId &&
            tab.bucket === bucket.name &&
            (!split || tab.id !== (focusedPane === 'right' ? activeId : rightId)),
        ));
    const id = existing ? existing.id : newTabId();
    if (!existing && tabs.length >= 30) {
      notify('最多打开 30 个标签，请先关闭部分标签', true);
      return;
    }
    setTabs((prev) =>
      prev.some((t) => t.id === id)
        ? prev.map((tab) =>
            tab.id === id && prefix !== undefined
              ? {
                  ...tab,
                  prefix,
                  query: '',
                  searchQuery: '',
                  selection: [],
                  anchor: '',
                  scrollTop: 0,
                  history: [...tab.history.slice(0, tab.position + 1), prefix],
                  position: tab.position + 1,
                }
              : tab,
          )
        : [
            ...prev,
            {
              ...initialTab,
              id,
              connectionId,
              bucket: bucket.name,
              region: bucket.region,
              prefix: prefix || '',
              query: '',
              history: [prefix || ''],
              position: 0,
            },
          ],
    );
    if (focusedPane === 'right' && split) setRightId(id);
    else setActiveId(id);
    setNewTabMode(false);
    setPage('files');
    setConnectionMenu(undefined);
  }
  function closeTab(id: string) {
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeId === id) setActiveId(remaining.at(-1)?.id || '');
    if (rightId === id) setRightId(remaining.find((tab) => tab.id !== activeId)?.id || '');
    setTabMenu(undefined);
    listCache.current.forEach((_value, key) => {
      if (JSON.parse(key)[0] === id) {
        listCache.current.delete(key);
        scrollPositions.current.delete(key);
      }
    });
  }
  function activateTab(id: string) {
    if (split && focusedPane === 'right') {
      if (id === activeId) setActiveId(rightId);
      setRightId(id);
    } else {
      if (split && id === rightId) setRightId(activeId);
      setActiveId(id);
    }
    setPage('files');
  }
  function cloneTab(tab: WorkspaceTab, toRight = false) {
    if (tabs.length >= 30) {
      notify('最多打开 30 个标签，请先关闭部分标签', true);
      return;
    }
    const copy = duplicateTab(tab);
    setTabs((previous) => [...previous, copy]);
    if (toRight || (split && focusedPane === 'right')) setRightId(copy.id);
    else setActiveId(copy.id);
    if (toRight) setSplit(true);
    setTabMenu(undefined);
    setPage('files');
  }
  function startObjectDrag(event: DragEvent, source: ObjectDragSource) {
    if (!source.objects.length) return;
    const token = crypto.randomUUID();
    objectDrag.current = {
      token,
      source,
    };
    event.dataTransfer.setData(objectDragType, token);
    event.dataTransfer.effectAllowed = 'copyMove';
  }
  function dropObjects(event: DragEvent, target: WorkspaceTab, prefix: string) {
    const saved = objectDrag.current;
    objectDrag.current = undefined;
    if (!saved || event.dataTransfer.getData(objectDragType) !== saved.token) return;
    if (
      (saved.source.connectionId === DEMO_ID) !== (target.connectionId === DEMO_ID) ||
      (target.connectionId === DEMO_ID && saved.source.bucket !== target.bucket)
    ) {
      notify('演示空间仅支持同一 Bucket 内复制或移动', true);
      return;
    }
    setOperationContext({
      ...saved.source,
      operation: event.shiftKey ? 'move' : 'copy',
      destination: {
        connectionId: target.connectionId,
        bucket: target.bucket,
        prefix,
      },
    });
  }
  async function expandConnection(id: string, force = false) {
    setConnectionMenu(undefined);
    const next = new Set(expanded);
    if (next.has(id) && !force) {
      next.delete(id);
      setExpanded(next);
      return;
    }
    next.add(id);
    setExpanded(next);
    setBucketLoading(id);
    try {
      const buckets = await storage.buckets(id);
      setBucketMap((prev) => ({
        ...prev,
        [id]: buckets,
      }));
      return buckets;
    } catch (e) {
      notify(errorMessage(e), true);
    } finally {
      setBucketLoading(undefined);
    }
  }
  async function saveConnection(c: Connection) {
    setConnections((prev) => [...prev.filter((p) => p.id !== c.id), c]);
    setModal(null);
    if (editConnection) {
      setTabs((previous) => previous.filter((tab) => tab.connectionId !== c.id));
      listCache.current.clear();
      setRevision((value) => value + 1);
    }
    setEditConnection(undefined);
    const buckets = await expandConnection(c.id, true);
    if (buckets?.[0]) openBucket(c.id, buckets[0]);
    setConnectionDraft(undefined);
    notify('连接已保存');
  }
  async function removeConnection() {
    if (!removeId) return;
    try {
      await storage.removeConnection(removeId);
      setConnections((prev) => prev.filter((c) => c.id !== removeId));
      setTabs((prev) => prev.filter((t) => t.connectionId !== removeId));
      if (tabs.find((t) => t.id === activeId)?.connectionId === removeId)
        setActiveId(tabs.find((t) => t.connectionId !== removeId)?.id || '');
      setRemoveId(undefined);
      notify('连接已移除');
    } catch (e) {
      notify(errorMessage(e), true);
    }
  }
  async function loadMore() {
    if (!current || !cursor || moreLoading) return;
    const id = requestId.current;
    setMoreLoading(true);
    try {
      const result = await storage.list({
        connectionId: current.connectionId,
        bucket: current.bucket,
        prefix: current.searchQuery && current.searchMode === 'bucket' ? '' : current.prefix,
        query: current.searchQuery,
        matchMode: current.searchMode === 'prefix' ? 'prefix' : undefined,
        cursor,
      });
      if (id === requestId.current) {
        const merged = [
          ...new Map([...objects, ...result.objects].map((o) => [o.key, o])).values(),
        ];
        setObjects(merged);
        setCursor(result.cursor);
        setScanned((p) => p + (result.scanned || 0));
        listCache.current.set(listKey, {
          objects: merged,
          cursor: result.cursor,
          scanned: scanned + (result.scanned || 0),
          revision,
        });
      }
    } catch (e) {
      notify(errorMessage(e), true);
    } finally {
      if (id === requestId.current) setMoreLoading(false);
    }
  }
  function toggleChecked(key: string) {
    selectionCursor.current = key;
    updateTab({
      anchor: key,
    });
    setChecked((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  }
  function selectObject(
    o: StorageObject,
    event?: {
      ctrlKey: boolean;
      metaKey: boolean;
      shiftKey: boolean;
    },
  ) {
    selectionCursor.current = o.key;
    listRef.current?.focus({
      preventScroll: true,
    });
    if (event?.shiftKey && current?.anchor) {
      const start = visibleObjects.findIndex((item) => item.key === current.anchor);
      const end = visibleObjects.findIndex((item) => item.key === o.key);
      if (start >= 0 && end >= 0) {
        const range = visibleObjects
          .slice(Math.min(start, end), Math.max(start, end) + 1)
          .map((item) => item.key);
        setChecked(
          (previous) => new Set([...(event.ctrlKey || event.metaKey ? previous : []), ...range]),
        );
        return;
      }
    }
    if (event?.ctrlKey || event?.metaKey) toggleChecked(o.key);
    else setSelected(o.key);
  }
  function openObject(o: StorageObject) {
    if (o.kind === 'folder') navigate(o.key);
    else {
      setSelected(o.key);
      setInspector(true);
      setPreviewVersion((value) => value + 1);
    }
  }
  function showContextMenu(e: ReactMouseEvent, object?: StorageObject) {
    e.preventDefault();
    e.stopPropagation();
    menuOrigin.current = listRef.current;
    if (object && !checked.has(object.key)) setSelected(object.key);
    if (!object) setSelected('');
    setContextMenu({
      x: Math.max(8, Math.min(e.clientX, window.innerWidth - 210)),
      y: Math.max(8, Math.min(e.clientY, window.innerHeight - 315)),
      object,
    });
  }
  function openCopySubmenu() {
    const menuRect = menuRef.current?.getBoundingClientRect();
    const wrapRect = submenuWrapRef.current?.getBoundingClientRect();
    setSubmenuFlip({
      left: Boolean(menuRect && menuRect.right + 210 > window.innerWidth),
      up: Boolean(wrapRect && wrapRect.top + 200 > window.innerHeight),
    });
    setCopySubmenu(true);
  }
  function closeContextMenu() {
    setContextMenu(undefined);
    menuOrigin.current?.focus({
      preventScroll: true,
    });
  }
  async function copyPath(path: string) {
    try {
      await copyText(path);
      notify('对象路径已复制');
    } catch {
      notify('复制失败，请重试', true);
    }
  }
  function startPathEditing() {
    setPathDraft(current?.prefix || '');
    setPathEditing(true);
  }
  function newFolder() {
    setFolderName('');
    setFolderError('');
    setModal('folder');
  }
  function goUp() {
    if (current?.prefix) {
      const parentEnd = current.prefix.lastIndexOf('/', current.prefix.length - 2);
      navigate(parentEnd >= 0 ? current.prefix.slice(0, parentEnd + 1) : '');
    }
  }
  function submitSearch() {
    if (!current) return;
    const query = current.query.trim();
    const searchMode = current.searchMode === 'loaded' ? 'bucket' : current.searchMode;
    updateTab({
      searchMode,
      searchQuery: query,
      selection: [],
      anchor: '',
      scrollTop: 0,
    });
    const key = JSON.stringify([current.id, current.prefix, query, searchMode]);
    scrollPositions.current.delete(key);
    listCache.current.delete(key);
    if (query === current.searchQuery) setRevision((value) => value + 1);
  }
  function searchBucket(query: string) {
    if (!current || !query.trim()) return;
    const key = JSON.stringify([current.id, current.prefix, query.trim(), 'bucket']);
    listCache.current.delete(key);
    scrollPositions.current.delete(key);
    setRevision((value) => value + 1);
    updateTab({
      searchMode: 'bucket',
      query: query.trim(),
      searchQuery: query.trim(),
      selection: [],
      anchor: '',
      scrollTop: 0,
    });
    setPage('files');
    setModal(null);
    setConnectionQuery('');
    requestAnimationFrame(() => {
      if (!document.querySelector('dialog[open]'))
        listRef.current?.focus({
          preventScroll: true,
        });
    });
  }
  async function download(items: StorageObject[]) {
    if (!current || !items.length || downloadBusy) return;
    setDownloadBusy(true);
    try {
      await storage.download(current.connectionId, current.bucket, items);
    } catch (e) {
      notify(errorMessage(e), true);
    } finally {
      setDownloadBusy(false);
    }
  }
  function beginOperation(operation: ObjectOperation) {
    if (!current || !selectedObjects.length) return;
    closeContextMenu();
    setOperationContext({
      connectionId: current.connectionId,
      bucket: current.bucket,
      objects: selectedObjects,
      operation,
    });
  }
  async function executeOperation(id: string) {
    setOperationContext(undefined);
    try {
      const task = await storage.executeOperation(id);
      if (
        task.status === 'completed' &&
        operationContext?.operation === 'move' &&
        objectClipboard?.mode === 'move' &&
        operationContext.connectionId === objectClipboard.connectionId &&
        operationContext.bucket === objectClipboard.bucket
      )
        setObjectClipboard((previous) => (previous === objectClipboard ? undefined : previous));
      setRevision((value) => value + 1);
      setToast({
        text:
          task.status === 'completed'
            ? '对象操作已完成'
            : task.status === 'cancelled'
              ? '操作已取消，已完成的更改保留，请查看任务记录'
              : task.error || '操作未全部完成，请查看任务记录',
        error: task.status === 'failed',
        transfers: true,
      });
    } catch (error) {
      notify(errorMessage(error), true);
    }
  }
  async function transferAction(id: string, action: 'cancel' | 'retry' | 'pause' | 'reveal') {
    try {
      if (action === 'cancel') await storage.cancelTransfer(id);
      else if (action === 'pause') await storage.pauseTransfer(id);
      else if (action === 'reveal') await storage.revealTransfer(id);
      else {
        await storage.retryTransfer(id);
        setRevision((value) => value + 1);
      }
    } catch (error) {
      notify(errorMessage(error), true);
    }
  }
  function stageUpload(items: UploadItem[]) {
    if (!current || !items.length || uploadBusy || pendingUpload) return;
    setPendingUpload({
      connectionId: current.connectionId,
      bucket: current.bucket,
      prefix: current.prefix,
      items,
    });
  }
  function discardUpload() {
    const paths = pendingUpload?.items.flatMap((item) => (item.path ? [item.path] : [])) || [];
    setPendingUpload(undefined);
    if (window.ossDesk && paths.length)
      void storage
        .feature('files:discard-clipboard', {
          paths,
        })
        .catch((error) => notify(errorMessage(error), true));
  }
  async function batchTransfers(action: 'pause-all' | 'resume-all' | 'retry-failed') {
    try {
      const demos =
        action === 'retry-failed'
          ? transfers.filter(
              (t) => t.id.startsWith('demo-') && t.status === 'failed' && t.canRetry !== false,
            )
          : [];
      const [result, ...demoResults] = await Promise.all([
        window.ossDesk
          ? storage.feature<{
              count: number;
              errors: string[];
            }>(`transfers:${action}`)
          : Promise.resolve({
              count: 0,
              errors: [] as string[],
            }),
        ...demos.map((t) => storage.retryTransfer(t.id)),
      ]);
      const errors = [
        ...result.errors,
        ...demoResults.flatMap((t) => (t?.status === 'failed' ? [t.error || '演示任务失败'] : [])),
      ];
      notify(
        errors.length
          ? `已处理 ${result.count + demos.length} 项，${errors.length} 项失败：${errors[0]}`
          : `已处理 ${result.count + demos.length} 项任务`,
        errors.length > 0,
      );
      if (action !== 'pause-all') setRevision((value) => value + 1);
    } catch (error) {
      notify(errorMessage(error), true);
    }
  }
  function pasteObjects() {
    if (!objectClipboard || !current) return;
    if ((objectClipboard.connectionId === DEMO_ID) !== isDemo) {
      notify('演示空间与真实连接之间不支持对象迁移', true);
      return;
    }
    if (isDemo && objectClipboard.bucket !== current.bucket) {
      notify('浏览器演示暂不支持跨 Bucket 复制；请在桌面真实连接中使用', true);
      return;
    }
    setOperationContext({
      connectionId: objectClipboard.connectionId,
      bucket: objectClipboard.bucket,
      objects: objectClipboard.objects,
      operation: objectClipboard.mode,
      destination: {
        connectionId: current.connectionId,
        bucket: current.bucket,
        prefix: current.prefix,
      },
    });
  }
  useEffect(() => {
    async function paste(event: ClipboardEvent) {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        page !== 'files' ||
        !current ||
        !target?.closest('.file-workspace') ||
        target.closest('input:not([type="checkbox"]), textarea, select, [contenteditable]') ||
        document.querySelector('dialog[open]')
      )
        return;
      const files = Array.from(event.clipboardData?.files || []);
      if (!files.length) {
        if (objectClipboard) {
          event.preventDefault();
          pasteObjects();
        }
        return;
      }
      event.preventDefault();
      if (uploadBusy || pendingUpload || pasteRunning.current) return;
      pasteRunning.current = true;
      const staged: UploadItem[] = [];
      try {
        for (const file of files) {
          const filePath = !isDemo ? window.ossDesk?.filePath(file) : undefined;
          if (!isDemo && !filePath) {
            if (file.size > 20 * 1024 * 1024) throw new Error('单次剪贴板图片不能超过 20 MB');
            staged.push(
              await storage.feature<UploadItem>('files:stage-clipboard', {
                mime: file.type,
                content: await file.arrayBuffer(),
              }),
            );
          } else
            staged.push({
              name: file.name,
              file,
              path: filePath,
            });
        }
        if (document.querySelector('dialog[open]'))
          throw new Error('界面状态已变化，请关闭弹窗后重新粘贴');
        stageUpload(staged);
      } catch (error) {
        if (window.ossDesk)
          await storage
            .feature('files:discard-clipboard', {
              paths: staged.flatMap((item) => (item.path ? [item.path] : [])),
            })
            .catch(() => {});
        notify(errorMessage(error), true);
      } finally {
        pasteRunning.current = false;
      }
    }
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  });
  async function upload(
    context: UploadContext,
    conflict: ConflictPolicy,
    defaults?: UploadDefaults,
  ) {
    const { connectionId, bucket, prefix, items } = context;
    if (!items.length || uploadBusy || uploadRunning.current) return;
    setPendingUpload(undefined);
    setUploadBusy(true);
    uploadRunning.current = true;
    try {
      const summary = await storage.upload(connectionId, bucket, prefix, items, conflict, defaults);
      setRevision((r) => r + 1);
      const { completed, failed: failures, skipped, cancelled, paused = 0 } = summary;
      setToast({
        text: `上传任务已处理：${completed} 个成功，${failures} 个失败${skipped ? `，${skipped} 个跳过` : ''}${cancelled ? `，${cancelled} 个取消` : ''}${paused ? `，${paused} 个暂停，可到传输中心继续` : ''}`,
        error: failures > 0,
        transfers: true,
      });
    } catch (e) {
      if (window.ossDesk)
        await storage
          .feature('files:discard-clipboard', {
            paths: items.flatMap((item) => (item.path ? [item.path] : [])),
          })
          .catch(() => {});
      notify(errorMessage(e), true);
    } finally {
      setUploadBusy(false);
      uploadRunning.current = false;
    }
  }
  async function pickUpload(mode: 'files' | 'folder' = 'files') {
    if (!current) return;
    if (isDemo || !window.ossDesk) {
      (mode === 'folder' ? folderInputRef : inputRef).current?.click();
      return;
    }
    try {
      stageUpload(await storage.pickUpload(mode));
    } catch (e) {
      notify(errorMessage(e), true);
    }
  }
  function droppedFiles(list: FileList | File[]) {
    stageUpload(
      Array.from(list).map((file) => ({
        name: file.name,
        file,
        relativePath: file.webkitRelativePath || undefined,
        path: !isDemo ? window.ossDesk?.filePath(file) : undefined,
      })),
    );
  }
  async function createFolder() {
    if (!current) return;
    const name = folderName.trim();
    const error = folderNameError(name);
    if (error) {
      setFolderError(error);
      return;
    }
    setFolderBusy(true);
    try {
      await storage.createFolder(current.connectionId, current.bucket, current.prefix, name);
      setModal(null);
      setRevision((r) => r + 1);
      notify('文件夹已创建');
    } catch (e) {
      setFolderError(errorMessage(e));
    } finally {
      setFolderBusy(false);
    }
  }
  function changeSort(field: typeof sort.field) {
    setSort((s) => ({
      field,
      ascending: s.field === field ? !s.ascending : true,
    }));
  }
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      const target = e.target instanceof HTMLElement ? e.target : null;
      const editing = !!target?.closest(
        'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), textarea, select, [contenteditable="true"]',
      );
      if (document.querySelector('dialog[open]')) return;
      if (contextMenu) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeContextMenu();
        }
        return;
      }
      if (editing) return;
      const modifier = e.metaKey || e.ctrlKey;
      if (modifier && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setModal('command');
        setCommandQuery('');
        return;
      }
      if (modifier && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setLayoutPrefs((previous) => ({
          ...previous,
          sidebarCollapsed: !previous.sidebarCollapsed,
        }));
        return;
      }
      if (page !== 'files' || !current) return;
      const inWorkspace = !!target?.closest('.file-workspace') || target === document.body;
      if (!inWorkspace) return;
      if (
        modifier &&
        ['c', 'x'].includes(e.key.toLowerCase()) &&
        listRef.current?.contains(target) &&
        selectedObjects.length
      ) {
        e.preventDefault();
        const mode = e.key.toLowerCase() === 'c' ? 'copy' : 'move';
        setObjectClipboard({
          mode,
          connectionId: current.connectionId,
          bucket: current.bucket,
          objects: selectedObjects.map((object) => ({
            ...object,
          })),
        });
        notify(
          `已${mode === 'copy' ? '复制' : '剪切'} ${selectedObjects.length} 项，进入目标目录后粘贴`,
        );
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (modifier && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        startPathEditing();
      } else if (e.altKey && ['ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        if (e.key === 'ArrowUp') goUp();
        else goHistory(e.key === 'ArrowLeft' ? -1 : 1);
      } else if (e.key === 'Escape') {
        setChecked(new Set());
        setConnectionMenu(undefined);
      } else if (listRef.current?.contains(target)) {
        if (e.key === 'Delete' || e.key === 'F2') {
          if (selectedObjects.length && (e.key === 'Delete' || selectedObjects.length === 1)) {
            e.preventDefault();
            beginOperation(e.key === 'Delete' ? 'delete' : 'rename');
          }
        } else if (modifier && e.key.toLowerCase() === 'a') {
          e.preventDefault();
          setChecked(new Set(visibleObjects.map((o) => o.key)));
        } else if (
          ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) &&
          visibleObjects.length
        ) {
          e.preventDefault();
          const focused = visibleObjects.findIndex(
            (o) => o.key === (selected || selectionCursor.current || current.anchor),
          );
          const index =
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? visibleObjects.length - 1
                : Math.max(
                    0,
                    Math.min(visibleObjects.length - 1, focused + (e.key === 'ArrowDown' ? 1 : -1)),
                  );
          selectObject(visibleObjects[index], e);
          virtual.scrollToIndex(layout === 'grid' ? Math.floor(index / gridColumns) : index, {
            align: 'auto',
          });
        } else if (e.key === 'Enter' && selectedObject && target === listRef.current) {
          e.preventDefault();
          openObject(selectedObject);
        } else if (e.key === 'Enter' && checked.size === 1 && target === listRef.current) {
          const object = visibleObjects.find((o) => checked.has(o.key));
          if (object) {
            e.preventDefault();
            openObject(object);
          }
        } else if (e.key === ' ' && target === listRef.current && checked.size === 1) {
          e.preventDefault();
          setInspector((value) => !value);
        } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault();
          const bounds = listRef.current.getBoundingClientRect();
          menuOrigin.current = listRef.current;
          setContextMenu({
            x: Math.max(8, Math.min(bounds.left + 40, window.innerWidth - 210)),
            y: Math.max(8, Math.min(bounds.top + 40, window.innerHeight - 205)),
            object: selectedObjects[0],
          });
        }
      }
    }
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  });
  const crumbs = current?.prefix.split('/').filter(Boolean) || [];
  const connectionNeedle = connectionQuery.trim().toLowerCase();
  const visibleConnections = connections.filter(
    (c) =>
      !connectionNeedle ||
      c.name.toLowerCase().includes(connectionNeedle) ||
      bucketMap[c.id]?.some((b) => b.name.toLowerCase().includes(connectionNeedle)),
  );
  const fitted = fitLayout(
    windowWidth,
    layoutPrefs.sidebarWidth,
    layoutPrefs.inspectorWidth,
    layoutPrefs.sidebarCollapsed,
    inspector && !split && page === 'files' && !!current,
  );
  const inspectorOpen = fitted.right > 0;
  const isCurrentBookmarked =
    !!current &&
    bookmarks.some(
      (item) =>
        item.connectionId === current.connectionId &&
        item.bucket === current.bucket &&
        item.prefix === current.prefix,
    );
  const commandNeedle = commandQuery.trim().toLowerCase();
  return (
    <div
      className={`app-shell ${compact ? 'compact' : ''} ${inspectorOpen ? 'inspector-open' : ''} ${fitted.left === 0 ? 'sidebar-collapsed' : ''} ${window.ossDesk ? `platform-${window.ossDesk.platform}` : ''}`}
      style={
        {
          '--sidebar-width': `${fitted.left}px`,
          '--inspector-width': `${fitted.right}px`,
        } as CSSProperties
      }
      onClick={() => connectionMenu && setConnectionMenu(undefined)}
    >
      <header className="topbar">
        <button
          className="icon-button"
          aria-label={fitted.left === 0 ? i18nText('展开侧栏') : i18nText('折叠侧栏')}
          title={i18nText('折叠 / 展开侧栏 (Ctrl / ⌘ B)')}
          onClick={() =>
            setLayoutPrefs((previous) => ({
              ...previous,
              sidebarCollapsed: !previous.sidebarCollapsed,
            }))
          }
        >
          {fitted.left === 0 ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setPage('files');
          }}
          aria-label={i18nText('StorDock 首页')}
        >
          <Box size={20} strokeWidth={1.7} />
          <span>StorDock</span>
        </a>
        <nav className="main-navigation" aria-label={i18nText('主工具栏')}>
          <button className={page === 'files' ? 'active' : ''} onClick={() => setPage('files')}>
            <Files size={16} />
            <span>{i18nText('文件浏览')}</span>
          </button>
          <button
            className={page === 'transfers' ? 'active' : ''}
            onClick={() => setPage('transfers')}
          >
            <ArrowDownToLine size={16} />
            <span>{i18nText('传输中心')}</span>
            {running > 0 && <span className="nav-count">{running}</span>}
            {failed > 0 && (
              <span
                className="nav-count failed-count"
                aria-label={i18nText('{0} 项传输失败', [failed])}
              >
                {failed}
              </span>
            )}
          </button>
        </nav>
        <div className="topbar-right">
          <button
            className="command-trigger"
            title={i18nText('快速跳转 (Ctrl / ⌘ K)')}
            onClick={() => {
              setCommandQuery('');
              setModal('command');
            }}
          >
            <Search size={14} />
            <span>{i18nText('快速跳转')}</span>
            <kbd>Ctrl K</kbd>
          </button>
          <span className="topbar-divider" />
          <button
            className="icon-button"
            aria-label={
              resolvedTheme === 'dark' ? i18nText('切换浅色主题') : i18nText('切换深色主题')
            }
            title={
              theme === 'system'
                ? i18nText('当前跟随系统；点击切换主题')
                : resolvedTheme === 'dark'
                  ? i18nText('切换浅色主题')
                  : i18nText('切换深色主题')
            }
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'system' ? (
              <Monitor size={18} />
            ) : theme === 'dark' ? (
              <Moon size={18} />
            ) : (
              <Sun size={18} />
            )}
          </button>
          <button
            className="icon-button"
            aria-label={i18nText('帮助与快捷键')}
            title={i18nText('帮助与快捷键')}
            onClick={() => setModal('help')}
          >
            <HelpCircle size={18} />
          </button>
          <button
            className="icon-button"
            aria-label={i18nText('偏好设置')}
            title={i18nText('偏好设置')}
            onClick={() => setModal('settings')}
          >
            <Settings2 size={18} />
          </button>
        </div>
      </header>
      <aside className="sidebar">
        <div className="sidebar-heading">
          <strong>{i18nText('连接')}</strong>
          <div>
            <button
              className="icon-button"
              title={i18nText('刷新存储桶')}
              aria-label={i18nText('刷新存储桶')}
              onClick={() => expandConnection(current?.connectionId || DEMO_ID, true)}
            >
              <RefreshCw size={14} />
            </button>
            {window.ossDesk && (
              <button
                className="icon-button"
                title={i18nText('连接导入 / 导出')}
                aria-label={i18nText('连接导入 / 导出')}
                onClick={() => setModal('connections-tools')}
              >
                <Import size={14} />
              </button>
            )}
            <button
              className="icon-button"
              title={i18nText('新建存储连接')}
              aria-label={i18nText('新建存储连接')}
              onClick={() => setModal('connection')}
            >
              <Plus size={16} />
            </button>
          </div>
        </div>
        <label className="connection-search">
          <Search size={14} />
          <input
            aria-label={i18nText('搜索连接')}
            placeholder={i18nText('搜索连接、桶或目录和文件…')}
            title={i18nText('筛选连接与桶；按 Enter 搜索当前 Bucket 中全部目录和文件')}
            value={connectionQuery}
            onChange={(e) => setConnectionQuery(e.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && current && connectionQuery.trim()) {
                event.preventDefault();
                searchBucket(connectionQuery);
              }
            }}
          />
          {connectionQuery && (
            <button aria-label={i18nText('清除连接搜索')} onClick={() => setConnectionQuery('')}>
              <X size={13} />
            </button>
          )}
        </label>
        {connectionQuery.trim() && current && (
          <button className="sidebar-search-hint" onClick={() => searchBucket(connectionQuery)}>
            <Search size={12} />
            <span>
              {i18nText('搜索 ')}
              {current.bucket}
              {i18nText(' 内的目录和文件')}
            </span>
          </button>
        )}
        <div className="connection-tree">
          {bookmarks.length > 0 && (
            <div className="bookmarks">
              <div className="section-label">{i18nText('收藏路径')}</div>
              {bookmarks.map((item, index) => (
                <div
                  className="bookmark-row"
                  key={`${item.connectionId}/${item.bucket}/${item.prefix}`}
                >
                  <button
                    title={`${item.bucket}/${item.prefix}`}
                    onClick={() =>
                      openBucket(
                        item.connectionId,
                        {
                          name: item.bucket,
                          region: item.region,
                        },
                        item.prefix,
                      )
                    }
                  >
                    <Star size={12} />
                    <span>{item.name}</span>
                  </button>
                  <button
                    className="icon-button"
                    aria-label={i18nText('移除收藏 {0}', [item.name])}
                    onClick={() =>
                      setBookmarks((previous) => previous.filter((_, i) => i !== index))
                    }
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {visibleConnections.map((c) => (
            <div className="connection-group" key={c.id}>
              <div
                className={`connection-item ${expanded.has(c.id) || !!connectionNeedle ? 'expanded' : ''}`}
              >
                <button
                  className="connection-expand"
                  onClick={() => expandConnection(c.id)}
                  aria-expanded={expanded.has(c.id) || !!connectionNeedle}
                >
                  {bucketLoading === c.id ? (
                    <Loader2 size={12} className="spin" />
                  ) : expanded.has(c.id) || !!connectionNeedle ? (
                    <ChevronDown size={12} />
                  ) : (
                    <ChevronRight size={12} />
                  )}
                  <span className={`cloud-provider provider-${c.provider}`}>
                    {c.provider === 's3' ? <Box size={17} /> : <Cloud size={17} />}
                  </span>
                  <span className="connection-name">{c.name}</span>
                  <span
                    className={`environment-dot environment-${c.color || 'default'}`}
                    title={i18nText('环境色：{0}', [c.color || '默认'])}
                  />
                  {c.id === DEMO_ID ? (
                    <span className="demo-mini">DEMO</span>
                  ) : (
                    <span className="provider-mini">{c.provider === 's3' ? 'S3' : 'OSS'}</span>
                  )}
                </button>
                {c.id !== DEMO_ID && (
                  <button
                    className="tree-more"
                    aria-label={i18nText('{0}连接菜单', [c.name])}
                    onClick={(e) => {
                      e.stopPropagation();
                      setConnectionMenu(connectionMenu === c.id ? undefined : c.id);
                    }}
                  >
                    <MoreHorizontal size={15} />
                  </button>
                )}
                {connectionMenu === c.id && (
                  <div className="connection-menu" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => {
                        setBucketContext({
                          connection: c,
                        });
                        setConnectionMenu(undefined);
                      }}
                    >
                      <Plus size={13} />
                      {i18nText('新建存储桶')}
                    </button>
                    <button
                      onClick={() => {
                        setEditConnection(c);
                        setConnectionMenu(undefined);
                        setModal('connection');
                      }}
                    >
                      <Settings2 size={13} />
                      {i18nText('编辑连接')}
                    </button>
                    <button onClick={() => expandConnection(c.id, true)}>
                      <RefreshCw size={13} />
                      {i18nText('刷新存储桶')}
                    </button>
                    <button
                      className="danger"
                      onClick={() => {
                        setRemoveId(c.id);
                        setConnectionMenu(undefined);
                      }}
                    >
                      <Trash2 size={13} />
                      {i18nText('移除连接')}
                    </button>
                  </div>
                )}
              </div>
              {(expanded.has(c.id) || !!connectionNeedle) && (
                <div className="bucket-tree">
                  {bucketMap[c.id]
                    ?.filter(
                      (b) =>
                        !connectionNeedle ||
                        c.name.toLowerCase().includes(connectionNeedle) ||
                        b.name.toLowerCase().includes(connectionNeedle),
                    )
                    .map((b) => (
                      <DirectoryTree
                        key={b.name}
                        connectionId={c.id}
                        bucket={b}
                        currentPrefix={
                          current?.connectionId === c.id && current.bucket === b.name
                            ? current.prefix
                            : undefined
                        }
                        revision={revision}
                        onOpen={(prefix) => openBucket(c.id, b, prefix)}
                        onSettings={
                          c.id !== DEMO_ID
                            ? () =>
                                setBucketContext({
                                  connection: c,
                                  bucket: b.name,
                                })
                            : undefined
                        }
                      />
                    ))}
                  {bucketMap[c.id]?.length === 0 && (
                    <span className="tree-empty">{i18nText('没有可访问的存储桶')}</span>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {visibleConnections.length === 0 && (
          <p className="tree-empty">{i18nText('没有匹配的连接或存储桶')}</p>
        )}
        <div className="sidebar-bottom">
          <span>
            <ShieldCheck size={13} />
            {i18nText('凭据仅保存在本机')}
          </span>
          <span>v0.6.0</span>
        </div>
      </aside>
      <div className="main-shell">
        {page === 'files' && (
          <div className="workspace-tabs">
            <div className="tabs-scroll">
              {tabs.map((t) => {
                const isLeft = activeId === t.id;
                const isRight = split && rightId === t.id;
                return (
                  <div
                    key={t.id}
                    className={`workspace-tab ${isLeft || isRight ? 'active' : ''}`}
                    title={`${connections.find((c) => c.id === t.connectionId)?.name || ''} · ${t.bucket}/${t.prefix}`}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setTabMenu({ id: t.id, x: event.clientX, y: event.clientY });
                    }}
                  >
                    <button
                      className="tab-main"
                      onClick={() => {
                        activateTab(t.id);
                      }}
                    >
                      <Database size={13} />
                      <span>{tabLabel(t)}</span>
                      {split && isLeft && <span className="tab-pane-badge">L</span>}
                      {split && isRight && <span className="tab-pane-badge">R</span>}
                      <span
                        className={`environment-dot environment-${connections.find((c) => c.id === t.connectionId)?.color || 'default'}`}
                      />
                    </button>
                    <button
                      className="tab-close"
                      aria-label={i18nText('关闭 {0} 标签', [t.bucket])}
                      onClick={() => closeTab(t.id)}
                    >
                      <X size={12} />
                    </button>
                  </div>
                );
              })}
              <button
                className="new-tab"
                title={i18nText('新建目录标签')}
                aria-label={i18nText('新建目录标签')}
                onClick={() => {
                  setNewTabMode(true);
                  setCommandQuery('');
                  setModal('command');
                }}
              >
                <Plus size={15} />
              </button>
            </div>
            <div className="tabs-actions">
              <button
                className={`tabs-split-button ${split ? 'is-active' : ''}`}
                aria-label={i18nText('分屏视图')}
                title={i18nText('分屏视图')}
                aria-pressed={split}
                onClick={() => {
                  if (split) {
                    setSplit(false);
                    setFocusedPane('left');
                  } else if (current) cloneTab(current, true);
                }}
                disabled={!current}
              >
                <Columns2 size={14} />
                <span>{i18nText('分屏视图')}</span>
              </button>
            </div>
          </div>
        )}
        <main className="content-shell">
          {page === 'transfers' ? (
            <Transfers
              transfers={transfers}
              onBatch={batchTransfers}
              onClear={() => {
                void storage
                  .clearTransfers()
                  .then(() =>
                    setTransfers((prev) =>
                      prev.filter((task) => isActiveTransfer(task) || task.status === 'paused'),
                    ),
                  )
                  .catch((error) => notify(errorMessage(error), true));
              }}
              onCancel={(id) => void transferAction(id, 'cancel')}
              onRetry={(id) => void transferAction(id, 'retry')}
              onPause={(id) => void transferAction(id, 'pause')}
              onReveal={(id) => void transferAction(id, 'reveal')}
            />
          ) : !current ? (
            <div className="large-empty no-workspace">
              <span className="empty-preview-icon">
                <Cloud size={36} />
              </span>
              <h2>{i18nText('连接你的云端空间')}</h2>
              <p>{i18nText('从左侧选择一个存储桶，或创建新的连接。')}</p>
              <button className="button primary" onClick={() => setModal('connection')}>
                <Plus size={15} />
                {i18nText('新建连接')}
              </button>
              <button
                className="button ghost"
                onClick={() =>
                  openBucket(DEMO_ID, {
                    name: 'studio-assets',
                    region: 'cn-hangzhou',
                  })
                }
              >
                {i18nText('浏览演示空间')}
                <ArrowRight size={14} />
              </button>
            </div>
          ) : (
            <div className={`split-workspace ${split ? 'is-split' : ''}`} ref={splitWorkspaceRef}>
              <div
                className={`file-workspace ${inspectorOpen ? 'with-inspector' : ''} ${split && focusedPane === 'left' ? 'is-focused' : ''}`}
                style={
                  split
                    ? {
                        flexBasis: `${splitRatio}%`,
                        width: `${splitRatio}%`,
                      }
                    : undefined
                }
                onPointerDownCapture={() => setFocusedPane('left')}
                onFocusCapture={() => setFocusedPane('left')}
                aria-label={split ? i18nText('左侧面板') : undefined}
              >
                <section
                  className="explorer"
                  onDragEnter={(e) => {
                    if (e.dataTransfer.types.includes('Files')) {
                      e.preventDefault();
                      dragDepth.current++;
                      setDragging(true);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (!e.dataTransfer.types.includes('Files')) return;
                    e.preventDefault();
                    dragDepth.current--;
                    if (dragDepth.current <= 0) {
                      setDragging(false);
                      dragDepth.current = 0;
                    }
                  }}
                  onDragOver={(e) => {
                    if (
                      e.dataTransfer.types.includes('Files') ||
                      e.dataTransfer.types.includes(objectDragType)
                    ) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect =
                        e.shiftKey && e.dataTransfer.types.includes(objectDragType)
                          ? 'move'
                          : 'copy';
                    }
                  }}
                  onDrop={async (e) => {
                    e.preventDefault();
                    setDragging(false);
                    dragDepth.current = 0;
                    if (e.dataTransfer.types.includes(objectDragType)) {
                      const row = (e.target as HTMLElement).closest<HTMLElement>(
                        '[data-folder-key]',
                      );
                      dropObjects(e, current, row?.dataset.folderKey || current.prefix);
                      return;
                    }
                    try {
                      if (window.ossDesk && !isDemo) droppedFiles(e.dataTransfer.files);
                      else stageUpload(await readDroppedItems(e.dataTransfer.items));
                    } catch (error) {
                      notify(errorMessage(error), true);
                    }
                  }}
                >
                  <div className="browser-panel">
                    <div className="path-toolbar">
                      <div className="history-buttons">
                        <button
                          className="icon-button"
                          disabled={!current.position}
                          title={i18nText('后退')}
                          aria-label={i18nText('后退')}
                          onClick={() => goHistory(-1)}
                        >
                          <ArrowLeft size={15} />
                        </button>
                        <button
                          className="icon-button"
                          disabled={current.position === current.history.length - 1}
                          title={i18nText('前进')}
                          aria-label={i18nText('前进')}
                          onClick={() => goHistory(1)}
                        >
                          <ArrowRight size={15} />
                        </button>
                        <button
                          className="icon-button"
                          title={i18nText('上一级 (Alt+↑)')}
                          aria-label={i18nText('上一级')}
                          disabled={!current.prefix}
                          onClick={goUp}
                        >
                          <ArrowUp size={15} />
                        </button>
                      </div>
                      {pathEditing ? (
                        <form
                          className="path-editor"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const path = pathDraft.replace(/^\/+/, '');
                            if (/[\x00-\x1f]/.test(path)) {
                              notify('路径不能包含控制字符', true);
                              return;
                            }
                            navigate(path && !path.endsWith('/') ? `${path}/` : path);
                            setPathEditing(false);
                            listRef.current?.focus();
                          }}
                        >
                          <input
                            ref={pathRef}
                            aria-label={i18nText('目录路径')}
                            value={pathDraft}
                            placeholder={i18nText('输入相对 Bucket 的目录路径，Enter 跳转')}
                            onChange={(e) => setPathDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.stopPropagation();
                                setPathEditing(false);
                                listRef.current?.focus();
                              }
                            }}
                            onBlur={() => setPathEditing(false)}
                          />
                        </form>
                      ) : (
                        <div
                          className="breadcrumbs"
                          title={`${current.bucket}/${current.prefix}`}
                          onDoubleClick={(e) => {
                            if (!(e.target as HTMLElement).closest('button, details'))
                              startPathEditing();
                          }}
                        >
                          <span
                            className={`environment-dot environment-${connection?.color || 'default'}`}
                          />
                          <button title={i18nText('根目录')} onClick={() => navigate('')}>
                            <HardDrive size={14} />
                            <span>{current.bucket}</span>
                          </button>
                          {crumbs.length > 2 && (
                            <span className="crumb">
                              <ChevronRight size={12} />
                              <details className="crumb-overflow">
                                <summary aria-label={i18nText('展开上级路径')}>…</summary>
                                <div>
                                  {crumbs.slice(0, -2).map((crumb, index) => (
                                    <button
                                      key={index}
                                      onClick={(e) => {
                                        e.currentTarget.closest('details')?.removeAttribute('open');
                                        navigate(`${crumbs.slice(0, index + 1).join('/')}/`);
                                      }}
                                    >
                                      {crumb}
                                    </button>
                                  ))}
                                </div>
                              </details>
                            </span>
                          )}
                          {crumbs.slice(-2).map((crumb, offset) => {
                            const index = Math.max(0, crumbs.length - 2) + offset;
                            return (
                              <span className="crumb" key={index}>
                                <ChevronRight size={12} />
                                <button
                                  onClick={() =>
                                    navigate(`${crumbs.slice(0, index + 1).join('/')}/`)
                                  }
                                >
                                  {crumb}
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}
                      {!pathEditing && (
                        <button
                          className="icon-button path-edit-button"
                          title={i18nText('编辑路径 (Ctrl/⌘+L)')}
                          aria-label={i18nText('编辑路径')}
                          onClick={startPathEditing}
                        >
                          <Pencil size={13} />
                        </button>
                      )}
                      <button
                        className="icon-button path-copy-button"
                        title={i18nText('复制当前路径')}
                        aria-label={i18nText('复制当前路径')}
                        onClick={() => copyPath(`${current.bucket}/${current.prefix}`)}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        className="icon-button"
                        aria-label={
                          isCurrentBookmarked
                            ? i18nText('取消收藏当前路径')
                            : i18nText('收藏当前路径')
                        }
                        title={
                          isCurrentBookmarked
                            ? i18nText('取消收藏当前路径')
                            : i18nText('收藏当前路径')
                        }
                        aria-pressed={isCurrentBookmarked}
                        onClick={() => {
                          const exists = bookmarks.some(
                            (item) =>
                              item.connectionId === current.connectionId &&
                              item.bucket === current.bucket &&
                              item.prefix === current.prefix,
                          );
                          if (exists) {
                            setBookmarks((previous) =>
                              previous.filter(
                                (item) =>
                                  !(
                                    item.connectionId === current.connectionId &&
                                    item.bucket === current.bucket &&
                                    item.prefix === current.prefix
                                  ),
                              ),
                            );
                            notify('已取消收藏当前路径');
                            return;
                          }
                          if (bookmarks.length >= 100) {
                            notify('最多收藏 100 个路径', true);
                            return;
                          }
                          setBookmarks((previous) => [
                            ...previous,
                            {
                              connectionId: current.connectionId,
                              bucket: current.bucket,
                              region: current.region,
                              prefix: current.prefix,
                              name:
                                current.prefix.split('/').filter(Boolean).pop() || current.bucket,
                            },
                          ]);
                          notify('已收藏当前路径');
                        }}
                      >
                        <Star size={15} fill={isCurrentBookmarked ? 'currentColor' : 'none'} />
                      </button>
                      {!isDemo && (
                        <button
                          className="icon-button"
                          aria-label={i18nText('当前存储桶设置')}
                          title={i18nText('存储桶设置')}
                          onClick={() =>
                            connection &&
                            setBucketContext({
                              connection,
                              bucket: current.bucket,
                            })
                          }
                        >
                          <Settings2 size={15} />
                        </button>
                      )}
                      {!isDemo && (
                        <button
                          className="icon-button"
                          aria-label={i18nText('同步本地目录')}
                          title={i18nText('同步本地目录')}
                          onClick={() => setModal('sync')}
                        >
                          <FolderSync size={16} />
                        </button>
                      )}

                      <div className="page-actions">
                        <button
                          className="button secondary new-file-button"
                          title={i18nText('新建文件')}
                          aria-label={i18nText('新建文件')}
                          onClick={() => setModal('new-file')}
                        >
                          <FilePlus size={14} />
                          <span>{i18nText('新建文件')}</span>
                        </button>
                        <button
                          className="button secondary new-folder-button"
                          title={i18nText('新建文件夹')}
                          aria-label={i18nText('新建文件夹')}
                          onClick={newFolder}
                        >
                          <FolderPlus size={14} />
                          <span>{i18nText('新建文件夹')}</span>
                        </button>
                        <div className="upload-split">
                          <button
                            className="button primary upload-main-button"
                            disabled={uploadBusy}
                            onClick={() => void pickUpload()}
                          >
                            {uploadBusy ? (
                              <Loader2 size={14} className="spin" />
                            ) : (
                              <Upload size={14} />
                            )}
                            <span>{i18nText('上传文件')}</span>
                          </button>
                          <button
                            className="button primary folder-upload-button"
                            disabled={uploadBusy}
                            title={i18nText('上传文件夹')}
                            aria-label={i18nText('上传文件夹')}
                            onClick={() => void pickUpload('folder')}
                          >
                            <FolderUp size={14} />
                          </button>
                        </div>
                      </div>

                      <div className="path-actions">
                        <button
                          className="icon-button"
                          aria-label={i18nText('刷新文件')}
                          title={i18nText('刷新')}
                          onClick={() => setRevision((r) => r + 1)}
                          disabled={loading}
                        >
                          <RefreshCw size={15} className={loading ? 'spin' : ''} />
                        </button>
                        <button
                          className={`icon-button ${inspector ? 'is-active' : ''}`}
                          title={i18nText('切换详情面板')}
                          aria-label={i18nText('切换详情面板')}
                          onClick={() => setInspector((v) => !v)}
                        >
                          <SlidersHorizontal size={15} />
                        </button>
                      </div>
                    </div>
                    <div className="file-toolbar">
                      {checked.size > 0 ? (
                        <div className="selection-bar">
                          <span>
                            <CheckCircle2 size={14} />
                            {i18nText('已选择 ')}
                            <strong>{checked.size}</strong>
                            {i18nText(' 项')}
                          </span>
                          <button
                            className="button mini"
                            disabled={downloadBusy || !selectedObjects.length}
                            onClick={() => download(selectedObjects)}
                          >
                            <Download size={13} />
                            {i18nText('下载所选')}
                          </button>
                          <button
                            className="icon-button"
                            aria-label={i18nText('更多文件操作')}
                            title={i18nText('更多操作')}
                            onClick={(e) => showContextMenu(e, selectedObjects[0])}
                          >
                            <MoreHorizontal size={14} />
                          </button>
                          <button className="button mini" onClick={() => setModal('batch-edit')}>
                            {i18nText('批量修改')}
                          </button>
                          <button
                            className="icon-button"
                            aria-label={i18nText('取消选择')}
                            onClick={() => setChecked(new Set())}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ) : (
                        <div className="filter-tabs">
                          {[
                            ['all', '全部文件'],
                            ['folder', '文件夹'],
                            ['image', '图片'],
                            ['document', '文档'],
                          ].map(([value, label]) => (
                            <button
                              key={value}
                              className={filter === value ? 'active' : ''}
                              onClick={() => setFilter(value)}
                            >
                              {i18nText(label)}
                              {value === 'all' && <span>{objects.length}</span>}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="file-toolbar-right">
                        <div className="search-compound">
                          <select
                            className="search-scope"
                            aria-label={i18nText('搜索范围')}
                            value={current.searchMode}
                            onChange={(e) =>
                              updateTab({
                                searchMode: e.target.value as WorkspaceTab['searchMode'],
                                searchQuery: '',
                                selection: [],
                                anchor: '',
                                scrollTop: 0,
                              })
                            }
                          >
                            <option value="loaded">{i18nText('当前列表')}</option>
                            <option value="prefix">{i18nText('按前缀定位（快）')}</option>
                            <option value="recursive">{i18nText('搜索子目录')}</option>
                            <option value="bucket">{i18nText('整个 Bucket（目录和文件）')}</option>
                          </select>
                          <label className="file-search">
                            <Search size={13} />
                            <input
                              ref={searchRef}
                              aria-label={i18nText('搜索文件')}
                              placeholder={
                                current.searchMode !== 'loaded'
                                  ? i18nText('搜索目录和文件，Enter 开始…')
                                  : i18nText('筛选列表，Enter 搜索整个桶…')
                              }
                              value={current.query}
                              onChange={(e) => {
                                updateTab({
                                  query: e.target.value,
                                  selection: [],
                                  anchor: '',
                                });
                                if (!e.target.value)
                                  updateTab({
                                    searchQuery: '',
                                  });
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  submitSearch();
                                }
                              }}
                            />
                            {current.query ? (
                              <button
                                aria-label={i18nText('清除搜索')}
                                onClick={() =>
                                  updateTab({
                                    query: '',
                                    searchQuery: '',
                                    selection: [],
                                    anchor: '',
                                  })
                                }
                              >
                                <X size={12} />
                              </button>
                            ) : (
                              <kbd>/</kbd>
                            )}
                          </label>
                          {current.searchMode !== 'loaded' && (
                            <button
                              className="icon-button search-submit-button"
                              aria-label={i18nText('开始搜索子目录')}
                              title={i18nText('按页扫描当前路径及子目录')}
                              disabled={!current.query.trim() || loading}
                              onClick={submitSearch}
                            >
                              <Search size={13} />
                            </button>
                          )}
                        </div>
                        <AdvancedFilters
                          value={current.advanced || {}}
                          onChange={(advanced) =>
                            updateTab({
                              advanced,
                              selection: [],
                              anchor: '',
                            })
                          }
                        />
                        <ColumnsControl value={columns} onChange={setColumns} />
                        <div className="layout-switch">
                          <button
                            className={layout === 'list' ? 'active' : ''}
                            title={i18nText('列表视图')}
                            aria-label={i18nText('列表视图')}
                            onClick={() => setLayout('list')}
                          >
                            <List size={15} />
                          </button>
                          <button
                            className={layout === 'grid' ? 'active' : ''}
                            title={i18nText('网格视图')}
                            aria-label={i18nText('网格视图')}
                            onClick={() => setLayout('grid')}
                          >
                            <LayoutGrid size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                    <ActiveFilterBar
                      value={current.advanced || {}}
                      onChange={(advanced) =>
                        updateTab({
                          advanced,
                          selection: [],
                          anchor: '',
                        })
                      }
                    />
                    {(current.searchQuery || current.query) && (
                      <div className="search-summary">
                        <Search size={12} />
                        <span>
                          {current.searchQuery
                            ? current.searchMode === 'prefix'
                              ? i18nText('按前缀定位：{0}/{1}{2}', [
                                  current.bucket,
                                  current.prefix,
                                  current.searchQuery,
                                ])
                              : i18nText('在「{0}」及子目录中搜索 “{1}”', [
                                  current.searchMode === 'bucket'
                                    ? current.bucket
                                    : current.prefix || current.bucket,
                                  current.searchQuery,
                                ])
                            : current.searchMode !== 'loaded'
                              ? current.searchMode === 'prefix'
                                ? i18nText('按 Enter 发起一次前缀列表请求；区分大小写')
                                : i18nText('按 Enter 搜索当前路径及子目录，扫描会产生正常请求费用')
                              : i18nText('筛选当前已加载列表：{0} 项匹配', [visibleObjects.length])}
                          {current.searchQuery &&
                            current.query.trim() !== current.searchQuery &&
                            i18nText(' · 关键词已修改，按 Enter 重新搜索')}
                        </span>
                        {current.searchQuery && current.searchMode !== 'prefix' && (
                          <small>
                            {loading || moreLoading
                              ? i18nText('正在扫描…')
                              : i18nText('已扫描 {0} 个对象{1}', [
                                  scanned,
                                  cursor ? i18nText('，可继续扫描') : i18nText('，扫描完成'),
                                ])}
                          </small>
                        )}
                      </div>
                    )}
                    <div
                      className="file-list-area"
                      ref={listRef}
                      tabIndex={0}
                      aria-label={i18nText('文件列表')}
                      onScroll={(e) => {
                        if (!loading && objectsKey === listKey)
                          scrollPositions.current.set(listKey, e.currentTarget.scrollTop);
                        if (
                          autoLoad &&
                          (!current.searchQuery || current.searchMode === 'prefix') &&
                          !loading &&
                          !moreLoading &&
                          cursor &&
                          e.currentTarget.scrollHeight -
                            e.currentTarget.scrollTop -
                            e.currentTarget.clientHeight <
                            150
                        )
                          void loadMore();
                      }}
                      onClick={(e) => {
                        if (!(e.target as HTMLElement).closest('button, input, [data-object-key]'))
                          setChecked(new Set());
                      }}
                      onContextMenu={(e) => showContextMenu(e)}
                    >
                      {listError ? (
                        <div className="large-empty error-state">
                          <Cloud size={32} />
                          <h3>{i18nText('暂时无法读取存储桶')}</h3>
                          <p>{i18nText(listError)}</p>
                          <button
                            className="button secondary"
                            onClick={() => setRevision((r) => r + 1)}
                          >
                            <RefreshCw size={14} />
                            {i18nText('重新加载')}
                          </button>
                        </div>
                      ) : loading || objectsKey !== listKey ? (
                        <div className="table-skeleton" aria-label={i18nText('正在加载文件')}>
                          <div className="skeleton-head" />
                          {Array.from(
                            {
                              length: 7,
                            },
                            (_, i) => (
                              <div className="skeleton-row" key={i}>
                                <i />
                                <span
                                  style={{
                                    width: `${35 + (i % 3) * 12}%`,
                                  }}
                                />
                                <em />
                              </div>
                            ),
                          )}
                        </div>
                      ) : !visibleObjects.length ? (
                        <div className="large-empty">
                          <span className="empty-preview-icon">
                            {current.query ? (
                              <Search size={30} strokeWidth={1.3} />
                            ) : (
                              <FolderOpen size={32} strokeWidth={1.3} />
                            )}
                          </span>
                          <h3>
                            {current.query
                              ? i18nText('没有找到匹配文件')
                              : filter !== 'all'
                                ? i18nText('没有此类型的文件')
                                : i18nText('这里，等待一些新内容')}
                          </h3>
                          <p>
                            {current.query
                              ? cursor
                                ? i18nText('搜索按页扫描云端对象，继续扫描以查找更多结果。')
                                : i18nText('试试其他关键词，或返回上一级目录。')
                              : filter !== 'all'
                                ? i18nText('切换类型筛选，查看其他文件。')
                                : i18nText('拖入文件，或点击上传，让工作从这里开始。')}
                          </p>
                          {!current.query && filter === 'all' && (
                            <button className="button secondary" onClick={() => void pickUpload()}>
                              <Upload size={14} />
                              {i18nText('上传第一个文件')}
                            </button>
                          )}
                        </div>
                      ) : layout === 'list' ? (
                        (() => {
                          const otherWidth = (
                            Object.entries(columns.widths) as [ColumnId, number][]
                          ).reduce(
                            (sum, [key, width]) =>
                              key === 'name' || columns.hidden.includes(key) ? sum : sum + width,
                            66,
                          );
                          const effectiveNameWidth = Math.max(
                            columns.widths.name,
                            Math.floor(listWidth - otherWidth - 2),
                          );
                          return (
                            <table
                              className="objects-table"
                              data-hidden={columns.hidden.join(' ')}
                              style={{
                                minWidth: otherWidth + effectiveNameWidth,
                              }}
                            >
                              <colgroup>
                                <col
                                  style={{
                                    width: 33,
                                  }}
                                />
                                {(Object.keys(columns.widths) as ColumnId[]).map((name) => (
                                  <col
                                    key={name}
                                    className={`${name === 'name' ? 'name' : name === 'date' ? 'date' : name === 'storage' ? 'storage' : name}-column`}
                                    style={{
                                      width:
                                        name === 'name' ? effectiveNameWidth : columns.widths[name],
                                    }}
                                  />
                                ))}
                                <col
                                  style={{
                                    width: 33,
                                  }}
                                />
                              </colgroup>
                              <thead>
                                <tr>
                                  <th className="checkbox-cell">
                                    <input
                                      ref={selectionRef}
                                      aria-label={i18nText('选择筛选后已加载的所有项目')}
                                      title={i18nText('全选仅作用于筛选后已加载的项目')}
                                      type="checkbox"
                                      checked={allChecked}
                                      disabled={!visibleObjects.length}
                                      onChange={() =>
                                        setChecked((prev) => {
                                          const next = new Set(prev);
                                          visibleObjects.forEach((o) =>
                                            allChecked ? next.delete(o.key) : next.add(o.key),
                                          );
                                          return next;
                                        })
                                      }
                                    />
                                  </th>
                                  <th className="name-heading">
                                    <button onClick={() => changeSort('name')}>
                                      {i18nText('文件名称')}
                                      {sort.field === 'name' ? (
                                        sort.ascending ? (
                                          <ArrowUp size={11} />
                                        ) : (
                                          <ArrowDown size={11} />
                                        )
                                      ) : (
                                        <ChevronDown size={11} />
                                      )}
                                    </button>
                                    <ColumnResize
                                      name="name"
                                      width={columns.widths.name}
                                      onChange={(width) => resizeColumn('name', width)}
                                    />
                                  </th>
                                  <th className="size-column">
                                    <button onClick={() => changeSort('size')}>
                                      {i18nText('大小')}
                                      {sort.field === 'size' &&
                                        (sort.ascending ? (
                                          <ArrowUp size={11} />
                                        ) : (
                                          <ArrowDown size={11} />
                                        ))}
                                    </button>
                                    <ColumnResize
                                      name="size"
                                      width={columns.widths.size}
                                      onChange={(width) => resizeColumn('size', width)}
                                    />
                                  </th>
                                  <th className="storage-column">
                                    {i18nText('存储类型')}
                                    <ColumnResize
                                      name="storage"
                                      width={columns.widths.storage}
                                      onChange={(width) => resizeColumn('storage', width)}
                                    />
                                  </th>
                                  <th className="date-column">
                                    <button onClick={() => changeSort('lastModified')}>
                                      {i18nText('修改时间')}
                                      {sort.field === 'lastModified' &&
                                        (sort.ascending ? (
                                          <ArrowUp size={11} />
                                        ) : (
                                          <ArrowDown size={11} />
                                        ))}
                                    </button>
                                    <ColumnResize
                                      name="date"
                                      width={columns.widths.date}
                                      onChange={(width) => resizeColumn('date', width)}
                                    />
                                  </th>
                                  <th className="etag-column">
                                    ETag
                                    <ColumnResize
                                      name="etag"
                                      width={columns.widths.etag}
                                      onChange={(width) => resizeColumn('etag', width)}
                                    />
                                  </th>
                                  <th className="path-column">
                                    {i18nText('完整相对路径')}
                                    <ColumnResize
                                      name="path"
                                      width={columns.widths.path}
                                      onChange={(width) => resizeColumn('path', width)}
                                    />
                                  </th>
                                  <th className="row-actions-column" />
                                </tr>
                              </thead>
                              <tbody>
                                {virtualRows[0]?.start > 31 && (
                                  <tr aria-hidden="true">
                                    <td
                                      colSpan={8}
                                      style={{
                                        height: virtualRows[0].start - 31,
                                        padding: 0,
                                        border: 0,
                                      }}
                                    />
                                  </tr>
                                )}
                                {virtualRows.map((row) => {
                                  const o = visibleObjects[row.index];
                                  return (
                                    <tr
                                      key={o.key}
                                      data-index={row.index}
                                      ref={virtual.measureElement}
                                      data-object-key={o.key}
                                      data-folder-key={o.kind === 'folder' ? o.key : undefined}
                                      draggable
                                      onDragStart={(event) =>
                                        startObjectDrag(event, {
                                          connectionId: current.connectionId,
                                          bucket: current.bucket,
                                          objects: checked.has(o.key) ? selectedObjects : [o],
                                        })
                                      }
                                      aria-selected={checked.has(o.key)}
                                      className={checked.has(o.key) ? 'selected checked-row' : ''}
                                      onClick={(e) => selectObject(o, e)}
                                      onDoubleClick={() => openObject(o)}
                                      onContextMenu={(e) => showContextMenu(e, o)}
                                    >
                                      <td className="checkbox-cell">
                                        <input
                                          type="checkbox"
                                          aria-label={i18nText('选择 {0}', [o.name])}
                                          checked={checked.has(o.key)}
                                          onClick={(e) => e.stopPropagation()}
                                          onDoubleClick={(e) => e.stopPropagation()}
                                          onChange={(e) =>
                                            selectObject(o, {
                                              ctrlKey: true,
                                              metaKey: false,
                                              shiftKey: (e.nativeEvent as MouseEvent).shiftKey,
                                            })
                                          }
                                        />
                                      </td>
                                      <td className="name-cell">
                                        <button
                                          draggable
                                          title={o.key}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              openObject(o);
                                            }
                                          }}
                                        >
                                          <ObjectIcon object={o} />
                                          <span>{o.name}</span>
                                          {o.kind === 'folder' && (
                                            <ChevronRight className="folder-chevron" size={12} />
                                          )}
                                        </button>
                                      </td>
                                      <td className="size-column">
                                        {o.kind === 'folder' ? '—' : formatBytes(o.size)}
                                      </td>
                                      <td className="storage-column">
                                        {o.kind === 'folder' ? (
                                          '—'
                                        ) : (
                                          <span className="storage-class">
                                            {storageClassLabel(o.storageClass)}
                                          </span>
                                        )}
                                      </td>
                                      <td className="date-column">{dateLabel(o.lastModified)}</td>
                                      <td className="etag-column" title={o.etag}>
                                        {o.etag || '—'}
                                      </td>
                                      <td className="path-column" title={o.key}>
                                        {o.key}
                                      </td>
                                      <td className="row-actions-column">
                                        {o.kind === 'file' ? (
                                          <button
                                            className="icon-button row-download"
                                            title={i18nText('下载文件')}
                                            aria-label={i18nText('下载 {0}', [o.name])}
                                            onDoubleClick={(e) => e.stopPropagation()}
                                            disabled={downloadBusy}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              download([o]);
                                            }}
                                          >
                                            <ArrowDownToLine size={14} />
                                          </button>
                                        ) : (
                                          <ChevronRight size={13} />
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                                {!!virtualRows.length && (
                                  <tr aria-hidden="true">
                                    <td
                                      colSpan={8}
                                      style={{
                                        height: Math.max(
                                          0,
                                          virtual.getTotalSize() - (virtualRows.at(-1)!.end - 31),
                                        ),
                                        padding: 0,
                                        border: 0,
                                      }}
                                    />
                                  </tr>
                                )}
                              </tbody>
                            </table>
                          );
                        })()
                      ) : (
                        <div
                          className="objects-grid virtual-grid"
                          style={{
                            height: virtual.getTotalSize() + 28,
                            display: 'block',
                            position: 'relative',
                          }}
                        >
                          {virtualRows.flatMap((row) =>
                            visibleObjects
                              .slice(row.index * gridColumns, (row.index + 1) * gridColumns)
                              .map((o, column) => (
                                <div
                                  key={o.key}
                                  data-object-key={o.key}
                                  data-folder-key={o.kind === 'folder' ? o.key : undefined}
                                  draggable
                                  onDragStart={(event) =>
                                    startObjectDrag(event, {
                                      connectionId: current.connectionId,
                                      bucket: current.bucket,
                                      objects: checked.has(o.key) ? selectedObjects : [o],
                                    })
                                  }
                                  aria-selected={checked.has(o.key)}
                                  className={`object-card ${checked.has(o.key) ? 'selected' : ''}`}
                                  style={{
                                    position: 'absolute',
                                    top: row.start + 14,
                                    left: `calc(${(column * 100) / gridColumns}% + 8px)`,
                                    width: `calc(${100 / gridColumns}% - 16px)`,
                                    height: 184,
                                  }}
                                  onClick={(e) => selectObject(o, e)}
                                  onDoubleClick={() => openObject(o)}
                                  onContextMenu={(e) => showContextMenu(e, o)}
                                >
                                  <div
                                    className={`object-card-art ${o.kind === 'folder' ? 'folder-art' : ''}`}
                                  >
                                    <button
                                      className="card-open"
                                      draggable
                                      aria-label={i18nText('选择 {0}', [o.name])}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          openObject(o);
                                        }
                                      }}
                                    >
                                      {isDemo &&
                                      objectType(o) === 'image' &&
                                      demoThumbnail(o.key) ? (
                                        <img src={demoThumbnail(o.key)} alt="" />
                                      ) : !isDemo && connection && objectType(o) === 'image' ? (
                                        <Thumbnail
                                          connection={connection}
                                          bucket={current.bucket}
                                          object={o}
                                        >
                                          <ObjectIcon object={o} size={35} boxed={false} />
                                        </Thumbnail>
                                      ) : (
                                        <ObjectIcon
                                          object={o}
                                          size={o.kind === 'folder' ? 44 : 35}
                                          boxed={false}
                                        />
                                      )}
                                    </button>
                                    <input
                                      className="card-checkbox"
                                      type="checkbox"
                                      aria-label={i18nText('选择 {0}', [o.name])}
                                      checked={checked.has(o.key)}
                                      onClick={(e) => e.stopPropagation()}
                                      onDoubleClick={(e) => e.stopPropagation()}
                                      onChange={(e) =>
                                        selectObject(o, {
                                          ctrlKey: true,
                                          metaKey: false,
                                          shiftKey: (e.nativeEvent as MouseEvent).shiftKey,
                                        })
                                      }
                                    />
                                  </div>
                                  <div className="object-card-caption">
                                    <button
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          openObject(o);
                                        }
                                      }}
                                      title={o.name}
                                    >
                                      {o.name}
                                    </button>
                                    <small>
                                      {o.kind === 'folder'
                                        ? i18nText('文件夹')
                                        : formatBytes(o.size)}
                                    </small>
                                    {o.kind === 'file' && (
                                      <button
                                        className="icon-button"
                                        aria-label={i18nText('下载 {0}', [o.name])}
                                        onDoubleClick={(e) => e.stopPropagation()}
                                        disabled={downloadBusy}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          download([o]);
                                        }}
                                      >
                                        <Download size={13} />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )),
                          )}
                        </div>
                      )}
                      {!loading && cursor && (
                        <div className="load-more">
                          <button
                            className="button secondary"
                            disabled={moreLoading}
                            onClick={loadMore}
                          >
                            {moreLoading ? (
                              <Loader2 className="spin" size={14} />
                            ) : (
                              <ChevronDown size={14} />
                            )}{' '}
                            {current.searchQuery
                              ? i18nText('继续扫描更多对象')
                              : i18nText('加载更多')}
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="list-footer">
                      <span>
                        {visibleObjects.length}
                        {i18nText(' 个对象')}
                        {filter !== 'all' && i18nText(' / {0} 个已加载', [objects.length])}
                        <i />
                        {files.length}
                        {i18nText(' 个文件')}
                        {cursor ? i18nText(' · 还有更多') : ''}
                        <i />
                        {formatBytes(files.reduce((sum, file) => sum + file.size, 0))}
                      </span>
                      <span>
                        <span className="tiny-key">↵</span>
                        {i18nText('打开 · Ctrl/⌘ 加选 · Shift 连选')}{' '}
                        <span className="footer-tip-separator" />
                        <Upload size={11} />
                        {i18nText(' 拖放文件即可上传')}
                      </span>
                    </div>
                  </div>
                  {dragging && (
                    <div className="drop-overlay">
                      <div>
                        <Upload size={38} strokeWidth={1.4} />
                        <h2>{i18nText('拖放文件到此处上传')}</h2>
                        <p>
                          {i18nText('上传到 ')}
                          {current.bucket}/{current.prefix}
                        </p>
                        <small>{i18nText('同名文件将保留，不会自动覆盖')}</small>
                      </div>
                    </div>
                  )}
                </section>
                {inspectorOpen && (
                  <PreviewPanel
                    object={selectedObject}
                    selection={selectedObjects}
                    preview={preview}
                    loading={previewLoading}
                    error={previewError}
                    onClose={() => setInspector(false)}
                    onDownload={() => download(selectedObjects)}
                    onShare={
                      !isDemo && selectedObject
                        ? () =>
                            setShareContext({
                              connectionId: current.connectionId,
                              bucket: current.bucket,
                              objectKey: selectedObject.key,
                            })
                        : undefined
                    }
                    downloadBusy={downloadBusy}
                    onRetry={() => setPreviewRevision((value) => value + 1)}
                    onCopyError={() => notify('复制失败，请重试', true)}
                    previewVersion={previewVersion}
                    onManage={selectedObject ? () => setModal('object-tools') : undefined}
                    bucket={current.bucket}
                    connection={connection}
                    region={current.region}
                    images={visibleObjects.filter((object) => objectType(object) === 'image')}
                    revision={revision}
                    onChanged={() => setRevision((value) => value + 1)}
                  />
                )}
              </div>
              {split && tabs.find((tab) => tab.id === rightId) && (
                <>
                  <div
                    className="split-divider"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={i18nText('调整分屏比例')}
                    aria-valuenow={Math.round(splitRatio)}
                    aria-valuemin={30}
                    aria-valuemax={70}
                    tabIndex={0}
                    title={i18nText('拖拽调整分屏比例，双击还原 50/50')}
                    onDoubleClick={() => setSplitRatio(50)}
                    onPointerDown={(event) => {
                      event.preventDefault();
                      const container = splitWorkspaceRef.current;
                      if (!container) return;
                      const rect = container.getBoundingClientRect();
                      const target = event.currentTarget;
                      target.setPointerCapture(event.pointerId);
                      const move = (e: PointerEvent) => {
                        const pct = ((e.clientX - rect.left) / rect.width) * 100;
                        setSplitRatio(Math.max(30, Math.min(70, pct)));
                      };
                      const up = () => {
                        target.removeEventListener('pointermove', move);
                        target.removeEventListener('pointerup', up);
                        target.removeEventListener('pointercancel', up);
                      };
                      target.addEventListener('pointermove', move);
                      target.addEventListener('pointerup', up);
                      target.addEventListener('pointercancel', up);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowLeft') setSplitRatio((v) => Math.max(30, v - 2));
                      if (event.key === 'ArrowRight') setSplitRatio((v) => Math.min(70, v + 2));
                    }}
                  />
                  <SplitPane
                    tab={tabs.find((tab) => tab.id === rightId)!}
                    tabs={tabs.filter((tab) => tab.id !== activeId)}
                    connections={connections}
                    revision={revision}
                    focused={focusedPane === 'right'}
                    compact={compact}
                    onFocus={() => setFocusedPane('right')}
                    onClose={() => {
                      setSplit(false);
                      setFocusedPane('left');
                    }}
                    onActivate={setRightId}
                    onUpdate={(patch) =>
                      setTabs((previous) =>
                        previous.map((tab) =>
                          tab.id === rightId
                            ? {
                                ...tab,
                                ...patch,
                              }
                            : tab,
                        ),
                      )
                    }
                    onDragStart={startObjectDrag}
                    onDrop={dropObjects}
                    onOperation={(source, operation) =>
                      setOperationContext({
                        ...source,
                        operation,
                      })
                    }
                    onError={(message) => notify(message, true)}
                  />
                </>
              )}
            </div>
          )}
        </main>
      </div>
      <footer className="statusbar">
        <span>
          <span className="status-dot" />
          {isDemo
            ? i18nText('演示模式')
            : current
              ? connection?.provider === 's3'
                ? i18nText('S3 工作空间')
                : i18nText('OSS 工作空间')
              : i18nText('就绪')}
          <i />
          {current?.region || i18nText('本地工作空间')}
        </span>
        <button onClick={() => setPage('transfers')} aria-label={i18nText('查看传输任务')}>
          {running ? <Loader2 size={11} className="spin" /> : <CheckCircle2 size={11} />}{' '}
          {running
            ? i18nText('{0} 个任务正在传输 · {1}%', [running, transferProgress])
            : transfers.length
              ? i18nText('{0} 个传输已完成', [
                  transfers.filter((t) => t.status === 'completed').length,
                ])
              : i18nText('所有传输已就绪')}
          {running > 0 && (
            <span
              className="status-progress"
              role="progressbar"
              aria-label={i18nText('正在传输任务总体进度')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={transferProgress}
            >
              <i
                style={{
                  width: `${transferProgress}%`,
                }}
              />
            </span>
          )}
          {failed > 0 && (
            <span className="error-text">
              {failed}
              {i18nText(' 个失败')}
            </span>
          )}
          <ChevronRight size={11} />
        </button>
        <span className="statusbar-platform">
          {window.ossDesk?.platform || 'Web Preview'}
          <i />
          UTF-8
        </span>
      </footer>
      {tabMenu && (
        <div
          ref={tabMenuRef}
          className="object-context-menu tab-context-menu"
          aria-label={i18nText('标签操作')}
          style={{ left: tabMenu.x, top: tabMenu.y }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <button
            onClick={() => {
              const tab = tabs.find((item) => item.id === tabMenu.id);
              if (tab) cloneTab(tab);
            }}
          >
            <Copy size={13} />
            {i18nText('复制标签')}
          </button>
          <button
            onClick={() => {
              const tab = tabs.find((item) => item.id === tabMenu.id);
              if (tab) cloneTab(tab, true);
            }}
          >
            <Columns2 size={13} />
            {i18nText('在右侧分屏打开')}
          </button>
          <hr className="menu-divider" />
          <button
            onClick={() => {
              const keep = tabs.find((item) => item.id === tabMenu.id);
              if (keep) {
                setTabs([keep]);
                setActiveId(keep.id);
                setSplit(false);
              }
              setTabMenu(undefined);
            }}
          >
            <X size={13} />
            {i18nText('关闭其他标签')}
          </button>
          <button
            onClick={() => {
              const at = tabs.findIndex((item) => item.id === tabMenu.id);
              setTabs((previous) => previous.slice(0, at + 1));
              setTabMenu(undefined);
            }}
          >
            <ArrowRight size={13} />
            {i18nText('关闭右侧标签')}
          </button>
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        multiple
        className="visually-hidden"
        tabIndex={-1}
        onChange={(e) => {
          if (e.target.files) droppedFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={(element) => {
          folderInputRef.current = element;
          element?.setAttribute('webkitdirectory', '');
        }}
        type="file"
        multiple
        className="visually-hidden"
        tabIndex={-1}
        aria-label={i18nText('选择上传文件夹')}
        onChange={(e) => {
          if (e.target.files) droppedFiles(e.target.files);
          e.target.value = '';
        }}
      />
      {modal === 'object-tools' && current && selectedObject && connection && (
        <ObjectToolsDialog
          connection={connection}
          bucket={current.bucket}
          object={selectedObject}
          onClose={() => {
            setModal(null);
            setRevision((value) => value + 1);
          }}
          onChanged={() => setPreviewRevision((value) => value + 1)}
        />
      )}
      {modal === 'sync' && current && (
        <SyncDialog
          connectionId={current.connectionId}
          bucket={current.bucket}
          prefix={current.prefix}
          onClose={() => setModal(null)}
          onChanged={() => setRevision((value) => value + 1)}
        />
      )}
      {modal === 'connections-tools' && (
        <ConnectionToolsDialog
          onClose={() => setModal(null)}
          onImported={() => {
            void storage
              .connections()
              .then(setConnections)
              .catch((error) => notify(errorMessage(error), true));
          }}
          onDraft={(draft) => {
            setConnectionDraft(draft);
            setEditConnection(undefined);
            setModal('connection');
          }}
        />
      )}
      {shareContext && <ShareDialog {...shareContext} onClose={() => setShareContext(undefined)} />}
      {pendingUpload && (
        <UploadDialog
          context={pendingUpload}
          onClose={discardUpload}
          provider={
            connections.find((connection) => connection.id === pendingUpload.connectionId)?.provider
          }
          onStart={(policy, defaults) => void upload(pendingUpload, policy, defaults)}
        />
      )}
      {bucketContext &&
        (bucketContext.bucket ? (
          <BucketSettingsDialog
            connection={bucketContext.connection}
            bucket={bucketContext.bucket}
            onClose={() => setBucketContext(undefined)}
            onChanged={(deleted) => {
              const { connection, bucket } = bucketContext;
              if (deleted) {
                setTabs((previous) =>
                  previous.filter(
                    (tab) => tab.connectionId !== connection.id || tab.bucket !== bucket,
                  ),
                );
                setBookmarks((previous) =>
                  previous.filter(
                    (item) => item.connectionId !== connection.id || item.bucket !== bucket,
                  ),
                );
              }
              void storage
                .buckets(connection.id)
                .then((buckets) =>
                  setBucketMap((previous) => ({
                    ...previous,
                    [connection.id]: buckets,
                  })),
                )
                .catch((error) => notify(errorMessage(error), true));
              setRevision((value) => value + 1);
            }}
          />
        ) : (
          <BucketDialog
            connection={bucketContext.connection}
            onClose={() => setBucketContext(undefined)}
            onCreated={(name) => {
              const connection = bucketContext.connection;
              void storage
                .buckets(connection.id)
                .then((buckets) =>
                  setBucketMap((previous) => ({
                    ...previous,
                    [connection.id]: buckets,
                  })),
                )
                .catch((error) => notify(errorMessage(error), true));
              openBucket(connection.id, {
                name,
                region: connection.region,
              });
              notify('存储桶已创建');
            }}
          />
        ))}
      {operationContext && (
        <OperationDialog
          context={operationContext}
          onClose={() => setOperationContext(undefined)}
          onExecute={(id) => void executeOperation(id)}
        />
      )}
      {fitted.left > 0 && (
        <ResizeHandle
          side="sidebar"
          width={fitted.left}
          min={180}
          max={420}
          onResize={(sidebarWidth) =>
            setLayoutPrefs((previous) => ({
              ...previous,
              sidebarWidth,
            }))
          }
          onReset={() =>
            setLayoutPrefs((previous) => ({
              ...previous,
              sidebarWidth: defaultLayout.sidebarWidth,
            }))
          }
        />
      )}
      {inspectorOpen && (
        <ResizeHandle
          side="inspector"
          width={fitted.right}
          min={260}
          max={560}
          onResize={(inspectorWidth) =>
            setLayoutPrefs((previous) => ({
              ...previous,
              inspectorWidth,
            }))
          }
          onReset={() =>
            setLayoutPrefs((previous) => ({
              ...previous,
              inspectorWidth: defaultLayout.inspectorWidth,
            }))
          }
        />
      )}
      {toast && (
        <div
          className={`toast ${toast.error ? 'toast-error' : ''}`}
          role={toast.error ? 'alert' : 'status'}
        >
          {toast.error ? <HelpCircle size={17} /> : <CheckCircle2 size={17} />}
          <span>{i18nText(toast.text)}</span>
          {toast.transfers && (
            <button
              onClick={() => {
                setPage('transfers');
                setToast(undefined);
              }}
            >
              {i18nText('查看任务')}
            </button>
          )}
          <button aria-label={i18nText('关闭通知')} onClick={() => setToast(undefined)}>
            <X size={14} />
          </button>
        </div>
      )}
      {contextMenu && (
        <div
          ref={menuRef}
          className="object-context-menu"
          role="menu"
          aria-label={i18nText('文件操作菜单')}
          style={{
            left: contextMenu.x,
            top: contextMenu.y,
          }}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            const buttons = [
              ...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
            ];
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
              e.preventDefault();
              const next =
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? buttons.length - 1
                    : (index + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
              buttons[next]?.focus();
            } else if (e.key === 'Tab') {
              closeContextMenu();
            }
          }}
        >
          {contextMenu.object ? (
            <>
              {checked.size === 1 && (
                <>
                  <button
                    role="menuitem"
                    onClick={() => {
                      openObject(contextMenu.object!);
                      closeContextMenu();
                    }}
                  >
                    <FolderOpen size={14} />
                    {contextMenu.object.kind === 'folder'
                      ? i18nText('打开文件夹')
                      : i18nText('预览文件')}
                    <kbd>Enter</kbd>
                  </button>
                  <hr className="menu-divider" />
                </>
              )}
              <button
                role="menuitem"
                disabled={downloadBusy || !selectedObjects.length}
                onClick={() => {
                  void download(selectedObjects);
                  closeContextMenu();
                }}
              >
                <Download size={14} />
                {i18nText('下载所选')}
              </button>
              {!isDemo &&
                selectedObjects.length === 1 &&
                selectedObjects[0].kind === 'file' &&
                current && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      setShareContext({
                        connectionId: current.connectionId,
                        bucket: current.bucket,
                        objectKey: selectedObjects[0].key,
                      });
                      closeContextMenu();
                    }}
                  >
                    <Link size={14} />
                    {i18nText('分享文件')}
                  </button>
                )}
              {!isDemo && connection && current ? (
                <div
                  ref={submenuWrapRef}
                  className={`context-submenu-wrap ${copySubmenu ? 'is-open' : ''}`}
                  onMouseEnter={openCopySubmenu}
                  onMouseLeave={() => setCopySubmenu(false)}
                >
                  <button
                    role="menuitem"
                    aria-haspopup="menu"
                    aria-expanded={copySubmenu}
                    onClick={() => (copySubmenu ? setCopySubmenu(false) : openCopySubmenu())}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowRight') {
                        event.preventDefault();
                        openCopySubmenu();
                      } else if (event.key === 'ArrowLeft' && copySubmenu) {
                        event.preventDefault();
                        setCopySubmenu(false);
                      }
                    }}
                  >
                    <Link size={14} />
                    {i18nText('复制链接')}
                    <ChevronRight size={13} className="submenu-arrow" />
                  </button>
                  {copySubmenu && (
                    <div
                      className={`context-submenu ${submenuFlip.left ? 'is-flip-left' : ''} ${submenuFlip.up ? 'is-flip-up' : ''}`.trim()}
                      role="menu"
                      aria-label={i18nText('复制链接')}
                      onKeyDown={(event) => {
                        if (event.key === 'ArrowLeft') {
                          event.preventDefault();
                          event.stopPropagation();
                          setCopySubmenu(false);
                          submenuWrapRef.current
                            ?.querySelector<HTMLButtonElement>(':scope > button')
                            ?.focus();
                        }
                      }}
                    >
                      <button
                        role="menuitem"
                        onClick={() => {
                          void copyPath(selectedObjects.map((o) => o.key).join('\n'));
                          closeContextMenu();
                        }}
                      >
                        <Copy size={13} />
                        {i18nText('复制对象路径')}
                      </button>
                      {(['HTTP', '自定义域名', 'OSS / S3 URI', 'Markdown'] as const).map(
                        (format) => (
                          <button
                            role="menuitem"
                            key={format}
                            onClick={() => {
                              try {
                                const urls = selectedObjects.map((object) => {
                                  const address = objectAddress(
                                    {
                                      ...connection,
                                      region: current.region,
                                    },
                                    current.bucket,
                                    object.key,
                                  );
                                  if (format === '自定义域名' && !address.customUrl)
                                    throw new Error('请先在连接高级配置中设置自定义域名');
                                  return format === 'OSS / S3 URI'
                                    ? address.uri
                                    : format === '自定义域名'
                                      ? address.customUrl!
                                      : format === 'Markdown'
                                        ? markdownLink(
                                            object.name,
                                            address.customUrl || address.httpUrl,
                                            objectType(object) === 'image',
                                          )
                                        : address.httpUrl;
                                });
                                void copyPath(urls.join('\n'));
                              } catch (error) {
                                notify(errorMessage(error), true);
                              }
                              closeContextMenu();
                            }}
                          >
                            <Link size={13} />
                            {i18nText(format)}
                          </button>
                        ),
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <button
                  role="menuitem"
                  onClick={() => {
                    void copyPath(selectedObjects.map((o) => o.key).join('\n'));
                    closeContextMenu();
                  }}
                >
                  <Copy size={14} />
                  {i18nText('复制对象路径')}
                </button>
              )}
              <hr className="menu-divider" />
              <button role="menuitem" onClick={() => beginOperation('copy')}>
                <Copy size={14} />
                {i18nText('复制到…')}
              </button>
              <button role="menuitem" onClick={() => beginOperation('move')}>
                <ArrowRight size={14} />
                {i18nText('移动到…')}
              </button>
              {checked.size === 1 && (
                <button role="menuitem" onClick={() => beginOperation('rename')}>
                  <Pencil size={14} />
                  {i18nText('重命名')}
                  <kbd>F2</kbd>
                </button>
              )}
              <button
                role="menuitem"
                onClick={() => {
                  closeContextMenu();
                  setModal('batch-edit');
                }}
              >
                <SlidersHorizontal size={14} />
                {i18nText('批量修改属性与标签…')}
              </button>
              <hr className="menu-divider" />
              <button
                role="menuitem"
                className="error-text"
                onClick={() => beginOperation('delete')}
              >
                <Trash2 size={14} />
                {i18nText('删除')}
                <kbd>Del</kbd>
              </button>
            </>
          ) : (
            <>
              {objectClipboard && (
                <button
                  role="menuitem"
                  onClick={() => {
                    pasteObjects();
                    closeContextMenu();
                  }}
                >
                  <Copy size={14} />
                  {i18nText('粘贴对象')}
                  <kbd>Ctrl / ⌘ V</kbd>
                </button>
              )}
              <button
                role="menuitem"
                disabled={uploadBusy}
                onClick={() => {
                  void pickUpload();
                  closeContextMenu();
                }}
              >
                <Upload size={14} />
                {i18nText('上传文件')}
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  closeContextMenu();
                  newFolder();
                }}
              >
                <FolderPlus size={14} />
                {i18nText('新建文件夹')}
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  closeContextMenu();
                  setModal('new-file');
                }}
              >
                <Plus size={14} />
                {i18nText('新建文件')}
              </button>
              <button
                role="menuitem"
                disabled={loading}
                onClick={() => {
                  setRevision((value) => value + 1);
                  closeContextMenu();
                }}
              >
                <RefreshCw size={14} />
                {i18nText('刷新')}
              </button>
            </>
          )}
        </div>
      )}
      {modal === 'connection' && (
        <ConnectionDialog
          connection={editConnection}
          draft={connectionDraft}
          onClose={() => {
            setModal(null);
            setEditConnection(undefined);
            setConnectionDraft(undefined);
          }}
          onSaved={saveConnection}
        />
      )}
      {modal === 'folder' && (
        <Modal
          title={i18nText('新建文件夹')}
          subtitle={i18nText('在 {0}/{1} 中创建一个新目录', [current?.bucket, current?.prefix])}
          onClose={() => !folderBusy && setModal(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createFolder();
            }}
          >
            <label className="field">
              {i18nText('文件夹名称')}
              <input
                autoFocus
                required
                maxLength={200}
                placeholder={i18nText('例如：project-assets')}
                value={folderName}
                onChange={(e) => {
                  setFolderName(e.target.value);
                  setFolderError('');
                }}
              />
            </label>
            {folderError && (
              <div className="inline-error" role="alert">
                {i18nText(folderError)}
              </div>
            )}
            <div className="modal-footer right">
              <button
                type="button"
                className="button secondary"
                disabled={folderBusy}
                onClick={() => setModal(null)}
              >
                {i18nText('取消')}
              </button>
              <button className="button primary" disabled={folderBusy}>
                {folderBusy ? <Loader2 size={15} className="spin" /> : <FolderPlus size={15} />}
                {i18nText('创建文件夹')}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {modal === 'new-file' && current && (
        <NewFileDialog
          connectionId={current.connectionId}
          bucket={current.bucket}
          prefix={current.prefix}
          onClose={() => setModal(null)}
          onChanged={() => setRevision((value) => value + 1)}
        />
      )}
      {modal === 'batch-edit' && current && connection && (
        <BatchEditDialog
          connection={connection}
          bucket={current.bucket}
          objects={selectedObjects}
          onClose={() => setModal(null)}
          onChanged={() => setRevision((value) => value + 1)}
        />
      )}
      {modal === 'settings' && (
        <SettingsDialog
          theme={theme}
          onThemeChange={setTheme}
          compact={compact}
          onCompactChange={setCompact}
          autoLoad={autoLoad}
          onAutoLoadChange={setAutoLoad}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'help' && (
        <Modal
          title={i18nText('帮助与快捷键')}
          subtitle={i18nText('常用操作与键盘快捷键')}
          onClose={() => setModal(null)}
        >
          <div className="help-list">
            {[
              ['折叠 / 展开侧栏', 'Ctrl / ⌘ B'],
              ['重命名所选对象', 'F2'],
              ['确认删除范围', 'Delete'],
              ['打开右键菜单', 'Shift F10'],
              ['复制 / 剪切对象', 'Ctrl / ⌘ C / X'],
              ['粘贴对象 / 上传剪贴板文件', 'Ctrl / ⌘ V'],
            ].map(([label, key]) => (
              <div key={label}>
                <span>{i18nText(label)}</span>
                <kbd>{key}</kbd>
              </div>
            ))}
            <div>
              <span>{i18nText('快速跳转存储桶')}</span>
              <kbd>Ctrl / ⌘ K</kbd>
            </div>
            <div>
              <span>{i18nText('聚焦文件搜索')}</span>
              <kbd>/</kbd>
            </div>
            <div>
              <span>{i18nText('取消文件选择')}</span>
              <kbd>Esc</kbd>
            </div>
            <div>
              <span>{i18nText('进入文件夹')}</span>
              <span>{i18nText('双击或选中后 Enter')}</span>
            </div>
            <div>
              <span>{i18nText('预览文件')}</span>
              <span>{i18nText('双击文件；Space 切换详情栏')}</span>
            </div>
            <div>
              <span>{i18nText('加选 / 连续选择')}</span>
              <kbd>{i18nText('Ctrl / ⌘ 点击 · Shift 点击')}</kbd>
            </div>
            <div>
              <span>{i18nText('全选已加载项目')}</span>
              <kbd>Ctrl / ⌘ A</kbd>
            </div>
            <div>
              <span>{i18nText('编辑目录路径')}</span>
              <kbd>Ctrl / ⌘ L</kbd>
            </div>
            <div>
              <span>{i18nText('上一级 / 后退 / 前进')}</span>
              <kbd>Alt ↑ / ← / →</kbd>
            </div>
            <div>
              <span>{i18nText('上传文件')}</span>
              <span>{i18nText('拖入列表或点击上传')}</span>
            </div>
          </div>
          <div className="help-note">
            <ShieldCheck size={18} />
            <p>
              {i18nText(
                '真实存储连接请使用桌面客户端。请使用对应服务的受限账号；指定 Bucket 可避免申请列举全部存储桶权限。当前列表筛选仅匹配已加载项目；搜索子目录会按页扫描当前路径下的对象，产生正常的 OSS 请求费用。',
              )}
            </p>
          </div>
          <div className="modal-footer right">
            <button className="button primary" onClick={() => setModal(null)}>
              {i18nText('知道了')}
            </button>
          </div>
        </Modal>
      )}
      {modal === 'command' && (
        <Modal
          title={newTabMode ? i18nText('新建目录标签') : i18nText('快速跳转')}
          onClose={() => {
            setModal(null);
            setNewTabMode(false);
          }}
        >
          <label className="command-search">
            <Search size={18} />
            <input
              autoFocus
              aria-label={i18nText('查找存储桶')}
              placeholder={i18nText('搜索桶、目录、文件或快捷命令…')}
              value={commandQuery}
              onChange={(e) => setCommandQuery(e.target.value)}
            />
            <kbd>ESC</kbd>
          </label>
          <div className="command-results">
            {commandNeedle && current && !newTabMode && (
              <button onClick={() => searchBucket(commandQuery)}>
                <Search size={17} />
                <div>
                  <strong>
                    {i18nText('搜索目录和文件：')}
                    {commandQuery}
                  </strong>
                  <small>
                    {i18nText('扫描当前 Bucket「')}
                    {current.bucket}
                    {i18nText('」全部目录')}
                  </small>
                </div>
                <ArrowRight size={15} />
              </button>
            )}
            {commandLoading && (
              <p className="object-info-loading" role="status">
                <Loader2 size={14} className="spin" />
                {i18nText('正在加载已保存连接的存储桶…')}
              </p>
            )}
            {commandErrors.map((error) => (
              <p key={error} className="inline-error" role="alert">
                {i18nText(error)}
              </p>
            ))}
            {bookmarks
              .filter((item) =>
                `${item.name} ${item.bucket} ${item.prefix} ${connections.find((c) => c.id === item.connectionId)?.name || ''}`
                  .toLowerCase()
                  .includes(commandNeedle),
              )
              .map((item) => (
                <button
                  key={`bookmark/${item.connectionId}/${item.bucket}/${item.prefix}`}
                  onClick={() => {
                    openBucket(
                      item.connectionId,
                      {
                        name: item.bucket,
                        region: item.region,
                      },
                      item.prefix,
                    );
                    setModal(null);
                  }}
                >
                  <Star size={17} />
                  <div>
                    <strong>{item.name}</strong>
                    <small>
                      {i18nText('收藏 · ')}
                      {item.bucket}/{item.prefix}
                    </small>
                  </div>
                  <ArrowUpRight size={15} />
                </button>
              ))}
            {connections.flatMap((c) =>
              (bucketMap[c.id] || [])
                .filter((b) => `${b.name} ${c.name}`.toLowerCase().includes(commandNeedle))
                .map((b) => (
                  <button
                    key={`${c.id}/${b.name}`}
                    onClick={() => {
                      openBucket(c.id, b);
                      setModal(null);
                    }}
                  >
                    <Database size={17} />
                    <div>
                      <strong>{b.name}</strong>
                      <small>
                        {c.name} · {b.region}
                      </small>
                    </div>
                    <ArrowUpRight size={15} />
                  </button>
                )),
            )}
            {i18nText('新建存储连接').toLowerCase().includes(commandNeedle) && (
              <button onClick={() => setModal('connection')}>
                <Plus size={17} />
                <div>
                  <strong>{i18nText('新建存储连接')}</strong>
                  <small>{i18nText('连接另一个云端空间')}</small>
                </div>
                <ArrowRight size={15} />
              </button>
            )}
            {i18nText('切换主题 外观 浅色 深色 系统').toLowerCase().includes(commandNeedle) && (
              <button onClick={() => setModal('settings')}>
                <Monitor size={17} />
                <div>
                  <strong>{i18nText('切换主题')}</strong>
                  <small>{i18nText('浅色、深色或跟随系统')}</small>
                </div>
                <ArrowRight size={15} />
              </button>
            )}
            {i18nText('打开传输中心').toLowerCase().includes(commandNeedle) && (
              <button
                onClick={() => {
                  setPage('transfers');
                  setModal(null);
                }}
              >
                <ArrowDownToLine size={17} />
                <div>
                  <strong>{i18nText('打开传输中心')}</strong>
                  <small>{i18nText('查看进度和失败任务')}</small>
                </div>
                <ArrowRight size={15} />
              </button>
            )}
          </div>
        </Modal>
      )}
      {removeId && (
        <Modal
          title={i18nText('移除此连接？')}
          subtitle={i18nText('仅删除本机连接配置和凭据，存储桶中的文件不受影响。')}
          onClose={() => setRemoveId(undefined)}
        >
          <p className="remove-connection-name">
            {connections.find((c) => c.id === removeId)?.name}
          </p>
          <div className="modal-footer right">
            <button className="button secondary" onClick={() => setRemoveId(undefined)}>
              {i18nText('取消')}
            </button>
            <button className="button danger-button" onClick={removeConnection}>
              <Trash2 size={14} />
              {i18nText('移除连接')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
