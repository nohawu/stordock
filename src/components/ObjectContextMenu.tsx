import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronRight,
  Copy,
  Download,
  FolderOpen,
  FolderPlus,
  Link,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { t as i18nText } from '../i18n/index';
import { markdownLink, objectAddress } from '../lib/addresses';
import { objectType } from '../lib/objects';
import type { Connection, ObjectOperation, StorageObject } from '../types';

export type ObjectContextMenuState = {
  x: number;
  y: number;
  object?: StorageObject;
};

export const ObjectContextMenu = memo(function ObjectContextMenu({
  menu,
  connection,
  bucket,
  region,
  checkedCount,
  selectedObjects,
  downloadBusy,
  uploadBusy,
  loading,
  hasClipboard,
  onClose,
  onOpenObject,
  onDownload,
  onShare,
  onCopyPath,
  onNotify,
  onBeginOperation,
  onBatchEdit,
  onPasteObjects,
  onPickUpload,
  onNewFolder,
  onNewFile,
  onRefresh,
}: {
  menu: ObjectContextMenuState;
  connection?: Connection;
  bucket?: string;
  region?: string;
  checkedCount: number;
  selectedObjects: StorageObject[];
  downloadBusy: boolean;
  uploadBusy: boolean;
  loading: boolean;
  hasClipboard: boolean;
  onClose(): void;
  onOpenObject(object: StorageObject): void;
  onDownload(objects: StorageObject[]): void;
  onShare(objectKey: string): void;
  onCopyPath(text: string): void;
  onNotify(message: string, error?: boolean): void;
  onBeginOperation(operation: ObjectOperation): void;
  onBatchEdit(): void;
  onPasteObjects(): void;
  onPickUpload(): void;
  onNewFolder(): void;
  onNewFile(): void;
  onRefresh(): void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const submenuWrapRef = useRef<HTMLDivElement>(null);
  const [copySubmenu, setCopySubmenu] = useState(false);
  const [submenuFlip, setSubmenuFlip] = useState<{ left: boolean; up: boolean }>({
    left: false,
    up: false,
  });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const bounds = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(menu.x, window.innerWidth - bounds.width - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(menu.y, window.innerHeight - bounds.height - 8))}px`;
  }, [menu]);

  useEffect(() => {
    setCopySubmenu(false);
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const dismiss = (event: Event) => {
      if (!(event.target instanceof Node) || !menuRef.current?.contains(event.target)) onClose();
    };
    document.addEventListener('pointerdown', dismiss);
    window.addEventListener('resize', dismiss);
    document.addEventListener('scroll', dismiss, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('resize', dismiss);
      document.removeEventListener('scroll', dismiss, true);
    };
  }, [menu, onClose]);

  function openCopySubmenu() {
    const menuRect = menuRef.current?.getBoundingClientRect();
    const wrapRect = submenuWrapRef.current?.getBoundingClientRect();
    setSubmenuFlip({
      left: Boolean(menuRect && menuRect.right + 210 > window.innerWidth),
      up: Boolean(wrapRect && wrapRect.top + 200 > window.innerHeight),
    });
    setCopySubmenu(true);
  }

  return (
    <div
      ref={menuRef}
      className="object-context-menu"
      role="menu"
      aria-label={i18nText('文件操作菜单')}
      style={{
        left: menu.x,
        top: menu.y,
      }}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        const buttons = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
        ];
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? buttons.length - 1
                : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
          buttons[next]?.focus();
        } else if (event.key === 'Tab') {
          onClose();
        }
      }}
    >
      {menu.object ? (
        <>
          {checkedCount === 1 && (
            <>
              <button
                role="menuitem"
                onClick={() => {
                  onOpenObject(menu.object!);
                  onClose();
                }}
              >
                <FolderOpen size={14} />
                {menu.object.kind === 'folder' ? i18nText('打开文件夹') : i18nText('预览文件')}
                <kbd>Enter</kbd>
              </button>
              <hr className="menu-divider" />
            </>
          )}
          <button
            role="menuitem"
            disabled={downloadBusy || !selectedObjects.length}
            onClick={() => {
              onDownload(selectedObjects);
              onClose();
            }}
          >
            <Download size={14} />
            {i18nText('下载所选')}
          </button>
          {selectedObjects.length === 1 && selectedObjects[0].kind === 'file' && bucket && (
            <button
              role="menuitem"
              onClick={() => {
                onShare(selectedObjects[0].key);
                onClose();
              }}
            >
              <Link size={14} />
              {i18nText('分享文件')}
            </button>
          )}
          {connection && bucket ? (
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
                      onCopyPath(selectedObjects.map((o) => o.key).join('\n'));
                      onClose();
                    }}
                  >
                    <Copy size={13} />
                    {i18nText('复制对象路径')}
                  </button>
                  {(['HTTP', '自定义域名', 'OSS / S3 URI', 'Markdown'] as const).map((format) => (
                    <button
                      role="menuitem"
                      key={format}
                      onClick={() => {
                        try {
                          const urls = selectedObjects.map((object) => {
                            const address = objectAddress(
                              {
                                ...connection,
                                region: region || connection.region,
                              },
                              bucket,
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
                          onCopyPath(urls.join('\n'));
                        } catch (error) {
                          onNotify(error instanceof Error ? error.message : '复制失败', true);
                        }
                        onClose();
                      }}
                    >
                      <Link size={13} />
                      {i18nText(format)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <button
              role="menuitem"
              onClick={() => {
                onCopyPath(selectedObjects.map((o) => o.key).join('\n'));
                onClose();
              }}
            >
              <Copy size={14} />
              {i18nText('复制对象路径')}
            </button>
          )}
          <hr className="menu-divider" />
          <button role="menuitem" onClick={() => onBeginOperation('copy')}>
            <Copy size={14} />
            {i18nText('复制到…')}
          </button>
          <button role="menuitem" onClick={() => onBeginOperation('move')}>
            <ArrowRight size={14} />
            {i18nText('移动到…')}
          </button>
          {checkedCount === 1 && (
            <button role="menuitem" onClick={() => onBeginOperation('rename')}>
              <Pencil size={14} />
              {i18nText('重命名')}
              <kbd>F2</kbd>
            </button>
          )}
          <button
            role="menuitem"
            onClick={() => {
              onClose();
              onBatchEdit();
            }}
          >
            <SlidersHorizontal size={14} />
            {i18nText('批量修改属性与标签…')}
          </button>
          <hr className="menu-divider" />
          <button role="menuitem" className="error-text" onClick={() => onBeginOperation('delete')}>
            <Trash2 size={14} />
            {i18nText('删除')}
            <kbd>Del</kbd>
          </button>
        </>
      ) : (
        <>
          {hasClipboard && (
            <button
              role="menuitem"
              onClick={() => {
                onPasteObjects();
                onClose();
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
              onPickUpload();
              onClose();
            }}
          >
            <Upload size={14} />
            {i18nText('上传文件')}
          </button>
          <button
            role="menuitem"
            onClick={() => {
              onClose();
              onNewFolder();
            }}
          >
            <FolderPlus size={14} />
            {i18nText('新建文件夹')}
          </button>
          <button
            role="menuitem"
            onClick={() => {
              onClose();
              onNewFile();
            }}
          >
            <Plus size={14} />
            {i18nText('新建文件')}
          </button>
          <button
            role="menuitem"
            disabled={loading}
            onClick={() => {
              onRefresh();
              onClose();
            }}
          >
            <RefreshCw size={14} />
            {i18nText('刷新')}
          </button>
        </>
      )}
    </div>
  );
});
