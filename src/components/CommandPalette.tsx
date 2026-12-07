import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Database,
  Loader2,
  Monitor,
  Plus,
  Search,
  Star,
} from 'lucide-react';
import { t as i18nText } from '../i18n/index';
import { Modal } from './Modal';
import type { Bookmark } from '../lib/workspace';
import type { Bucket, Connection } from '../types';

export function CommandPalette({
  newTabMode,
  query,
  onQueryChange,
  currentBucket,
  loading,
  errors,
  bookmarks,
  connections,
  bucketMap,
  onSearchBucket,
  onOpenBucket,
  onNewConnection,
  onOpenSettings,
  onOpenTransfers,
  onClose,
}: {
  newTabMode: boolean;
  query: string;
  onQueryChange(value: string): void;
  currentBucket?: string;
  loading: boolean;
  errors: string[];
  bookmarks: Bookmark[];
  connections: Connection[];
  bucketMap: Record<string, Bucket[]>;
  onSearchBucket(query: string): void;
  onOpenBucket(connectionId: string, bucket: Bucket, prefix?: string): void;
  onNewConnection(): void;
  onOpenSettings(): void;
  onOpenTransfers(): void;
  onClose(): void;
}) {
  const needle = query.trim().toLowerCase();

  return (
    <Modal title={newTabMode ? i18nText('新建目录标签') : i18nText('快速跳转')} onClose={onClose}>
      <label className="command-search">
        <Search size={18} />
        <input
          autoFocus
          aria-label={i18nText('查找存储桶')}
          placeholder={i18nText('搜索桶、目录、文件或快捷命令…')}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
        <kbd>ESC</kbd>
      </label>
      <div className="command-results">
        {needle && currentBucket && !newTabMode && (
          <button onClick={() => onSearchBucket(query)}>
            <Search size={17} />
            <div>
              <strong>
                {i18nText('搜索目录和文件：')}
                {query}
              </strong>
              <small>
                {i18nText('扫描当前 Bucket「')}
                {currentBucket}
                {i18nText('」全部目录')}
              </small>
            </div>
            <ArrowRight size={15} />
          </button>
        )}
        {loading && (
          <p className="object-info-loading" role="status">
            <Loader2 size={14} className="spin" />
            {i18nText('正在加载已保存连接的存储桶…')}
          </p>
        )}
        {errors.map((error) => (
          <p key={error} className="inline-error" role="alert">
            {i18nText(error)}
          </p>
        ))}
        {bookmarks
          .filter((item) =>
            `${item.name} ${item.bucket} ${item.prefix} ${connections.find((c) => c.id === item.connectionId)?.name || ''}`
              .toLowerCase()
              .includes(needle),
          )
          .map((item) => (
            <button
              key={`bookmark/${item.connectionId}/${item.bucket}/${item.prefix}`}
              onClick={() => {
                onOpenBucket(
                  item.connectionId,
                  {
                    name: item.bucket,
                    region: item.region,
                  },
                  item.prefix,
                );
                onClose();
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
            .filter((b) => `${b.name} ${c.name}`.toLowerCase().includes(needle))
            .map((b) => (
              <button
                key={`${c.id}/${b.name}`}
                onClick={() => {
                  onOpenBucket(c.id, b);
                  onClose();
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
        {i18nText('新建存储连接').toLowerCase().includes(needle) && (
          <button onClick={onNewConnection}>
            <Plus size={17} />
            <div>
              <strong>{i18nText('新建存储连接')}</strong>
              <small>{i18nText('连接另一个云端空间')}</small>
            </div>
            <ArrowRight size={15} />
          </button>
        )}
        {i18nText('切换主题 外观 浅色 深色 系统').toLowerCase().includes(needle) && (
          <button onClick={onOpenSettings}>
            <Monitor size={17} />
            <div>
              <strong>{i18nText('切换主题')}</strong>
              <small>{i18nText('浅色、深色或跟随系统')}</small>
            </div>
            <ArrowRight size={15} />
          </button>
        )}
        {i18nText('打开传输中心').toLowerCase().includes(needle) && (
          <button onClick={onOpenTransfers}>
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
  );
}
