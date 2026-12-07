import { useMemo, useState } from 'react';
import { Archive, File, Folder, Loader2, Search, X } from 'lucide-react';
import { t as i18nText } from '../i18n/index';
import { storage } from '../lib/storage';
import { formatBytes } from '../lib/objects';

export type ZipEntry = {
  name: string;
  directory: boolean;
  compressedSize: number;
  uncompressedSize: number;
  method: number;
};

type ZipListing = {
  entries: ZipEntry[];
  totalEntries: number;
  totalUncompressed: number;
  totalCompressed: number;
  truncated: boolean;
};

export function ZipPreview({
  connectionId,
  bucket,
  objectKey,
}: {
  connectionId: string;
  bucket: string;
  objectKey: string;
}) {
  const [listing, setListing] = useState<ZipListing>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  async function inspect() {
    setBusy(true);
    setError('');
    try {
      const result = await storage.feature<ZipListing>('object:preview-zip', {
        connectionId,
        bucket,
        key: objectKey,
      });
      setListing(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法读取 ZIP 目录');
    } finally {
      setBusy(false);
    }
  }

  const filtered = useMemo(() => {
    if (!listing) return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return listing.entries;
    return listing.entries.filter((item) => item.name.toLowerCase().includes(needle));
  }, [listing, query]);

  if (!listing) {
    return (
      <div className="zip-preview-empty">
        <Archive size={26} />
        <strong>{i18nText('ZIP 压缩包在线目录')}</strong>
        <small>{i18nText('仅读取文件尾部索引，无需下载完整压缩包即可查看内容清单。')}</small>
        <button
          type="button"
          className="button secondary"
          disabled={busy || !window.ossDesk}
          onClick={() => void inspect()}
        >
          {busy ? <Loader2 size={14} className="spin" /> : <Archive size={14} />}
          {busy ? i18nText('正在读取目录…') : i18nText('查看压缩包内容')}
        </button>
        {!window.ossDesk && (
          <small className="selection-note">{i18nText('此功能需要桌面客户端。')}</small>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {i18nText(error)}
          </p>
        )}
      </div>
    );
  }

  const ratio =
    listing.totalUncompressed > 0
      ? Math.max(0, Math.round((1 - listing.totalCompressed / listing.totalUncompressed) * 100))
      : 0;

  return (
    <div className="zip-preview">
      <div className="zip-preview-summary">
        <span>
          <Archive size={13} />
          {i18nText('{0} 项 · 解压后 {1}', [
            listing.totalEntries,
            formatBytes(listing.totalUncompressed),
          ])}
        </span>
        {ratio > 0 && <small>{i18nText('压缩率 {0}%', [ratio])}</small>}
      </div>
      <label className="zip-preview-search">
        <Search size={12} />
        <input
          value={query}
          placeholder={i18nText('筛选压缩包内路径…')}
          aria-label={i18nText('筛选压缩包内路径')}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query && (
          <button
            type="button"
            className="icon-button mini"
            aria-label={i18nText('清空搜索')}
            onClick={() => setQuery('')}
          >
            <X size={11} />
          </button>
        )}
      </label>
      <div className="zip-preview-list">
        {filtered.length === 0 ? (
          <p className="selection-note">{i18nText('没有匹配的压缩包条目')}</p>
        ) : (
          filtered.map((entry) => (
            <div className="zip-entry" key={entry.name} title={entry.name}>
              {entry.directory ? <Folder size={13} /> : <File size={13} />}
              <span className="zip-entry-name">{entry.name}</span>
              <span className="zip-entry-size">
                {entry.directory ? '—' : formatBytes(entry.uncompressedSize)}
              </span>
            </div>
          ))
        )}
      </div>
      {listing.truncated && (
        <small className="selection-note">{i18nText('仅显示前 2,000 个条目。')}</small>
      )}
    </div>
  );
}
