import { t as i18nText } from '../i18n/index';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  CircleAlert,
  HardDriveDownload,
  Loader2,
  Trash2,
  RotateCcw,
  Search,
  X,
  Files,
  FolderOpen,
  Pause,
  Play,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Transfer } from '../types';
import { formatBytes } from '../lib/objects';
import { isActiveTransfer, directionLabel } from '../lib/transfers';
import { storage } from '../lib/storage';
export function Transfers({
  transfers,
  onClear,
  onCancel,
  onRetry,
  onPause,
  onReveal,
  onBatch,
}: {
  transfers: Transfer[];
  onClear(): void;
  onCancel(id: string): void;
  onRetry(id: string): void;
  onPause(id: string): void;
  onReveal(id: string): void;
  onBatch(action: 'pause-all' | 'resume-all' | 'retry-failed'): Promise<void>;
}) {
  const [filter, setFilter] = useState('all');
  const [direction, setDirection] = useState('all');
  const [query, setQuery] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);
  async function batch(action: 'pause-all' | 'resume-all' | 'retry-failed') {
    setBatchBusy(true);
    try {
      await onBatch(action);
    } finally {
      setBatchBusy(false);
    }
  }
  const [concurrency, setConcurrency] = useState(3);
  const [configError, setConfigError] = useState('');
  const [configBusy, setConfigBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void storage
      .getTransferConcurrency()
      .then((value) => {
        if (alive) setConcurrency(value);
      })
      .catch((error) => {
        if (alive) setConfigError(error.message);
      });
    return () => {
      alive = false;
    };
  }, []);
  async function changeConcurrency(value: number) {
    setConfigBusy(true);
    setConfigError('');
    try {
      setConcurrency(await storage.setTransferConcurrency(value));
    } catch (error) {
      setConfigError(error instanceof Error ? error.message : '设置失败');
    } finally {
      setConfigBusy(false);
    }
  }
  const visible = transfers
    .filter((t) => `${t.name} ${t.bucket}`.toLowerCase().includes(query.trim().toLowerCase()))
    .filter(
      (t) =>
        direction === 'all' ||
        (direction === 'operation'
          ? !['upload', 'download'].includes(t.direction)
          : t.direction === direction),
    )
    .filter(
      (t) => filter === 'all' || (filter === 'running' ? isActiveTransfer(t) : t.status === filter),
    );
  const running = transfers.filter(isActiveTransfer).length;
  const paused = transfers.filter((t) => t.status === 'paused').length;
  const failed = transfers.filter((t) => t.status === 'failed').length;
  const completed = transfers.filter((t) => t.status === 'completed').length;
  return (
    <div className="transfers-page">
      <div className="page-heading">
        <div>
          <h1>{i18nText('传输中心')}</h1>
          <p>{i18nText('管理传输进度，继续未完成的任务或打开下载位置')}</p>
        </div>
        <div className="transfer-controls">
          <div className="control-group">
            <button
              className="button secondary"
              disabled={
                batchBusy ||
                !window.ossDesk ||
                !transfers.some(
                  (t) =>
                    !t.id.startsWith('demo-') &&
                    ['queued', 'running'].includes(t.status) &&
                    t.canPause !== false &&
                    ['upload', 'download'].includes(t.direction),
                )
              }
              onClick={() => void batch('pause-all')}
            >
              <Pause size={13} />
              {i18nText('全部暂停')}
            </button>
            <button
              className="button secondary"
              disabled={
                batchBusy || !transfers.some((t) => t.status === 'paused' && t.canRetry !== false)
              }
              onClick={() => void batch('resume-all')}
            >
              <Play size={13} />
              {i18nText('全部继续')}
            </button>
            <button
              className="button secondary"
              disabled={
                batchBusy || !transfers.some((t) => t.status === 'failed' && t.canRetry !== false)
              }
              onClick={() => void batch('retry-failed')}
            >
              <RotateCcw size={13} />
              {i18nText('重试所有失败项')}
            </button>
          </div>
          {window.ossDesk && (
            <label>
              {i18nText('同时传输')}{' '}
              <select
                aria-label={i18nText('同时传输数')}
                value={concurrency}
                disabled={configBusy}
                onChange={(event) => void changeConcurrency(Number(event.target.value))}
              >
                {Array.from(
                  {
                    length: 8,
                  },
                  (_, index) => (
                    <option key={index} value={index + 1}>
                      {index + 1}
                    </option>
                  ),
                )}
              </select>
            </label>
          )}
          <button
            className="button secondary"
            disabled={!transfers.some((t) => !isActiveTransfer(t) && t.status !== 'paused')}
            onClick={onClear}
          >
            <Trash2 size={14} />
            {i18nText('清除已结束')}
          </button>
        </div>
      </div>
      {configError && (
        <p className="error-text" role="alert">
          {i18nText(configError)}
        </p>
      )}
      <div className="transfer-summary">
        <span className="summary-symbol">
          <HardDriveDownload size={22} />
        </span>
        <div>
          <strong>
            {running ? i18nText('{0} 个任务正在传输', [running]) : i18nText('没有正在进行的传输')}
          </strong>
          <p>
            {transfers.length}
            {i18nText(' 个任务 · ')}
            {completed} {i18nText('个已完成')}
            {failed > 0 ? ` · ${failed} ${i18nText('个失败')}` : ''}
          </p>
        </div>
        {!window.ossDesk && (
          <span className="summary-hint">
            {i18nText('浏览器演示支持任务搜索和失败重试；暂停与继续需要桌面客户端。')}
          </span>
        )}
      </div>
      <div className="file-toolbar transfers-toolbar">
        <div className="filter-tabs">
          {(
            [
              ['all', '全部任务', transfers.length],
              ['running', '传输中', running],
              ['paused', '已暂停', paused],
              ['failed', '失败', failed],
              ['completed', '已完成', completed],
              ['cancelled', '已取消', 0],
              ['skipped', '已跳过', 0],
            ] as const
          ).map(([value, name, count]) => (
            <button
              key={value}
              aria-label={i18nText(name)}
              className={filter === value ? 'active' : ''}
              onClick={() => setFilter(value)}
            >
              {i18nText(name)}
              {count > 0 && (
                <span aria-hidden="true" className={value === 'failed' ? 'badge-danger' : ''}>
                  {count}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="file-toolbar-right">
          <select
            className="transfer-direction-select"
            aria-label={i18nText('筛选任务类型')}
            value={direction}
            onChange={(event) => setDirection(event.target.value)}
          >
            <option value="all">{i18nText('全部类型')}</option>
            <option value="upload">{i18nText('上传')}</option>
            <option value="download">{i18nText('下载')}</option>
            <option value="operation">{i18nText('对象操作')}</option>
          </select>
          <label className="file-search transfer-search-box">
            <Search size={14} />
            <input
              aria-label={i18nText('搜索传输任务')}
              placeholder={i18nText('按文件名或 Bucket 搜索任务…')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button
                type="button"
                aria-label={i18nText('清除任务搜索')}
                onClick={() => setQuery('')}
              >
                <X size={12} />
              </button>
            )}
          </label>
        </div>
      </div>
      <div className="transfer-list">
        {!visible.length ? (
          <div className="large-empty">
            <HardDriveDownload size={38} strokeWidth={1.2} />
            <h3>
              {filter === 'all' && !query
                ? i18nText('没有传输任务')
                : i18nText('没有符合条件的任务')}
            </h3>
            <p>
              {filter === 'all' && !query
                ? i18nText('上传或下载文件后，可以在这里查看进度和结果。')
                : i18nText('切换筛选条件，查看其他传输记录。')}
            </p>
          </div>
        ) : (
          visible.map((t) => (
            <div className="transfer-row" key={t.id}>
              <span className={`transfer-direction ${t.direction}`}>
                {t.direction === 'upload' ? (
                  <ArrowUpFromLine size={18} />
                ) : t.direction === 'download' ? (
                  <ArrowDownToLine size={18} />
                ) : (
                  <Files size={18} />
                )}
              </span>
              <div className="transfer-detail">
                <strong>
                  {t.status === 'completed' && t.direction === 'download' && t.localPath ? (
                    <button
                      className="transfer-filename"
                      title={i18nText('打开所在目录')}
                      onClick={() => onReveal(t.id)}
                    >
                      {t.name}
                    </button>
                  ) : (
                    t.name
                  )}
                </strong>
                <small>
                  {t.bucket} <span>·</span>{' '}
                  {isActiveTransfer(t) && t.transferred !== undefined && t.size > 0
                    ? `${formatBytes(t.transferred)} / ${formatBytes(t.size)}`
                    : formatBytes(t.size)}{' '}
                  <span>·</span> {directionLabel(t)}
                </small>
                {isActiveTransfer(t) && (
                  <div className="progress-track">
                    <i
                      style={{
                        width: `${t.progress}%`,
                      }}
                    />
                  </div>
                )}
                {t.error && <p className="error-text">{t.error}</p>}
                {isActiveTransfer(t) && !!t.speed && (
                  <small>
                    {formatBytes(t.speed)}/s
                    {t.remaining !== undefined
                      ? i18nText(' · 剩余约 {0}', [
                          t.remaining < 60
                            ? `${t.remaining} 秒`
                            : `${Math.ceil(t.remaining / 60)} 分钟`,
                        ])
                      : ''}
                  </small>
                )}
                {t.localPath && t.status === 'completed' && (
                  <small title={t.localPath}>{t.localPath}</small>
                )}
              </div>
              <span className={`transfer-status ${t.status}`}>
                {isActiveTransfer(t) ? (
                  <>
                    <Loader2 size={14} className="spin" />
                    {t.status === 'cancelling'
                      ? i18nText('正在停止…')
                      : t.status === 'queued'
                        ? i18nText('等待传输')
                        : `${t.progress}%`}
                  </>
                ) : t.status === 'completed' ? (
                  <>
                    <CheckCircle2 size={15} />
                    {i18nText('已完成')}
                  </>
                ) : t.status === 'failed' ? (
                  <>
                    <CircleAlert size={15} />
                    {i18nText('传输失败')}
                  </>
                ) : (
                  <>
                    {t.status === 'paused'
                      ? i18nText('已暂停')
                      : t.status === 'cancelled'
                        ? i18nText('已取消')
                        : i18nText('已跳过')}
                  </>
                )}
              </span>
              <div className="transfer-actions">
                {isActiveTransfer(t) &&
                  t.status !== 'cancelling' &&
                  t.canPause !== false &&
                  !t.id.startsWith('demo-') &&
                  ['upload', 'download'].includes(t.direction) && (
                    <button
                      className="icon-button"
                      aria-label={i18nText('暂停任务 {0}', [t.name])}
                      title={i18nText('暂停')}
                      onClick={() => onPause(t.id)}
                    >
                      <Pause size={14} />
                    </button>
                  )}
                {t.status === 'completed' && t.direction === 'download' && t.localPath && (
                  <button
                    className="icon-button reveal-download"
                    aria-label={i18nText('打开保存目录 {0}', [t.name])}
                    title={i18nText('打开所在目录：{0}', [t.localPath])}
                    onClick={() => onReveal(t.id)}
                  >
                    <FolderOpen size={17} />
                  </button>
                )}
                {t.status === 'paused' && (
                  <button
                    className="icon-button"
                    aria-label={i18nText('取消任务 {0}', [t.name])}
                    title={i18nText('取消并清理临时文件或分片')}
                    onClick={() => onCancel(t.id)}
                  >
                    <X size={14} />
                  </button>
                )}
                {isActiveTransfer(t) ? (
                  <button
                    className="icon-button"
                    aria-label={i18nText('取消任务 {0}', [t.name])}
                    disabled={t.status === 'cancelling'}
                    onClick={() => onCancel(t.id)}
                  >
                    <X size={14} />
                  </button>
                ) : ['failed', 'cancelled', 'paused'].includes(t.status) ? (
                  <button
                    className="button mini"
                    aria-label={`${t.status === 'paused' ? '继续任务' : '重试任务'} ${t.name}`}
                    disabled={t.canRetry === false}
                    title={t.canRetry === false ? i18nText('请重新选择对象并确认操作') : undefined}
                    onClick={() => onRetry(t.id)}
                  >
                    {t.status === 'paused' ? <Play size={13} /> : <RotateCcw size={13} />}
                    {t.status === 'paused' ? i18nText('继续') : i18nText('重试')}
                  </button>
                ) : (
                  <span className="transfer-action-placeholder" />
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
