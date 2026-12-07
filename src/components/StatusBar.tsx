import { memo } from 'react';
import { CheckCircle2, ChevronRight, Loader2 } from 'lucide-react';
import { t as i18nText } from '../i18n/index';

export const StatusBar = memo(function StatusBar({
  hasCurrent,
  provider,
  region,
  running,
  transferProgress,
  completedCount,
  totalTransfers,
  failed,
  onOpenTransfers,
}: {
  hasCurrent: boolean;
  provider?: 'aliyun' | 's3';
  region?: string;
  running: number;
  transferProgress: number;
  completedCount: number;
  totalTransfers: number;
  failed: number;
  onOpenTransfers(): void;
}) {
  return (
    <footer className="statusbar">
      <span>
        <span className="status-dot" />
        {hasCurrent
          ? provider === 's3'
            ? i18nText('S3 工作空间')
            : i18nText('OSS 工作空间')
          : i18nText('就绪')}
        <i />
        {region || i18nText('本地工作空间')}
      </span>
      <button onClick={onOpenTransfers} aria-label={i18nText('查看传输任务')}>
        {running ? <Loader2 size={11} className="spin" /> : <CheckCircle2 size={11} />}{' '}
        {running
          ? i18nText('{0} 个任务正在传输 · {1}%', [running, transferProgress])
          : totalTransfers
            ? i18nText('{0} 个传输已完成', [completedCount])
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
  );
});
