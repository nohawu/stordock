import { t as i18nText } from '../i18n/index';
import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { storage } from '../lib/storage';
import { formatBytes } from '../lib/objects';
type Profile = {
  id: string;
  name: string;
  connectionId: string;
  bucket: string;
  prefix: string;
  localRoot: string;
  direction: string;
  rules: string;
  strategy: string;
};
type Plan = {
  id: string;
  root: string;
  bucket: string;
  prefix: string;
  count: number;
  size: number;
  items: {
    relative: string;
    action: string;
    size: number;
  }[];
};
export function SyncDialog({
  connectionId,
  bucket,
  prefix,
  onClose,
  onChanged,
}: {
  connectionId: string;
  bucket: string;
  prefix: string;
  onClose(): void;
  onChanged(): void;
}) {
  const [direction, setDirection] = useState('upload'),
    [rules, setRules] = useState('.git/**\nnode_modules/**\n.DS_Store\nThumbs.db'),
    [strategy, setStrategy] = useState('mtime'),
    [profiles, setProfiles] = useState<Profile[]>([]),
    [profileId, setProfileId] = useState(''),
    [name, setName] = useState(''),
    [root, setRoot] = useState(''),
    [plan, setPlan] = useState<Plan>(),
    [busy, setBusy] = useState(false),
    [executing, setExecuting] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [dirty, setDirty] = useState(false),
    [progress, setProgress] = useState<{
      completed: number;
      failed: number;
      cancelled: number;
      total: number;
    }>();
  const profile = profiles.find((item) => item.id === profileId);
  const target = {
    connectionId: profile?.connectionId || connectionId,
    bucket: profile?.bucket || bucket,
    prefix: profile?.prefix ?? prefix,
  };
  useEffect(() => {
    let alive = true;
    void storage
      .feature<Profile[]>('sync:profiles-list')
      .then((result) => {
        if (alive) setProfiles(result);
      })
      .catch((error) => {
        if (alive) setError(error.message);
      });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(
    () =>
      storage.onFeatureProgress?.((value) => {
        if ('kind' in value && value.kind === 'sync' && value.requestId === plan?.id)
          setProgress(value);
      }),
    [plan?.id],
  );
  async function act(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await operation();
    } catch (error) {
      setError(error instanceof Error ? error.message : '同步失败');
    } finally {
      setBusy(false);
    }
  }
  function choose(id: string) {
    setDirty(false);
    setProfileId(id);
    const item = profiles.find((row) => row.id === id);
    if (item) {
      setName(item.name);
      setDirection(item.direction);
      setRules(item.rules);
      setStrategy(item.strategy);
      setRoot(item.localRoot);
    } else {
      setRoot('');
      setName('');
    }
    setMessage('');
  }
  async function compare() {
    await act(async () => {
      const result = await storage.feature<Plan | undefined>(
        'sync:prepare',
        profileId
          ? {
              profileId,
            }
          : {
              ...target,
              direction,
              rules,
              strategy,
              localRoot: root || undefined,
            },
      );
      setPlan(result);
      if (result) setRoot(result.root);
      setConfirmed(false);
      setProgress(undefined);
      setMessage('');
    });
  }
  async function save() {
    await act(async () => {
      if (!root) throw new Error('请先选择本地目录或比较一次');
      const row = await storage.feature<Profile>('sync:profiles-save', {
        ...target,
        id: profileId || undefined,
        name,
        localRoot: root,
        direction,
        rules,
        strategy,
      });
      setProfiles((previous) => [...previous.filter((item) => item.id !== row.id), row]);
      setProfileId(row.id);
      setDirty(false);
      setMessage('同步方案已保存。');
    });
  }
  return (
    <Modal
      title={i18nText('同步本地目录')}
      subtitle={`${target.bucket}/${target.prefix}`}
      onClose={() => {
        if (!busy || executing) onClose();
      }}
      wide
    >
      {!plan ? (
        <>
          <label className="field">
            {i18nText('历史同步方案')}
            <select
              aria-label={i18nText('历史同步方案')}
              value={profileId}
              disabled={busy}
              onChange={(event) => choose(event.target.value)}
            >
              <option value="">{i18nText('临时同步（当前目录）')}</option>
              {profiles.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.bucket}/{item.prefix}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {i18nText('同步方向')}
            <select
              aria-label={i18nText('同步方向')}
              value={direction}
              disabled={busy}
              onChange={(event) => {
                setDirection(event.target.value);
                setDirty(true);
              }}
            >
              <option value="upload">{i18nText('本地 → 当前远端目录')}</option>
              <option value="download">{i18nText('当前远端目录 → 本地')}</option>
            </select>
          </label>
          <label className="field">
            {i18nText('校验策略')}
            <select
              aria-label={i18nText('同步校验策略')}
              value={strategy}
              disabled={busy}
              onChange={(event) => {
                setStrategy(event.target.value);
                setDirty(true);
              }}
            >
              <option value="mtime">{i18nText('大小 + 修改时间')}</option>
              <option value="md5">{i18nText('本地 MD5 / 单分片 ETag')}</option>
            </select>
          </label>
          <label className="field">
            {i18nText('排除规则（每行一个，支持 *、**、?）')}
            <textarea
              aria-label={i18nText('同步排除规则')}
              rows={4}
              value={rules}
              disabled={busy}
              onChange={(event) => {
                setRules(event.target.value);
                setDirty(true);
              }}
            />
          </label>
          <p className="selection-note">
            {i18nText(
              '只新增或更新，不删除任一侧文件。MD5 模式适用于 ETag 为内容 MD5 的单分片对象；其他格式回退到大小与时间，启用服务端加密时请使用默认策略。',
            )}
          </p>
          <button
            className="button primary"
            disabled={busy || (!!profileId && dirty)}
            onClick={() => void compare()}
          >
            {busy
              ? i18nText('正在比较…')
              : profileId
                ? i18nText('按方案比较')
                : i18nText('选择本地目录并比较')}
          </button>
          {profileId && dirty && (
            <p className="selection-note">{i18nText('请先保存方案修改，再按方案比较。')}</p>
          )}
          <details className="sync-profile-editor">
            <summary>{i18nText('保存或管理同步方案')}</summary>
            <label className="field">
              {i18nText('方案名称')}
              <input
                aria-label={i18nText('同步方案名称')}
                value={name}
                disabled={busy}
                onChange={(event) => {
                  setName(event.target.value);
                  setDirty(true);
                }}
              />
            </label>
            <label className="field">
              {i18nText('本地目录')}
              <input aria-label={i18nText('同步本地目录')} value={root} readOnly />
            </label>
            <div className="feature-actions">
              <button
                className="button secondary"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const result = await storage.feature<
                      | {
                          path: string;
                        }
                      | undefined
                    >('sync:pick-root');
                    if (result) {
                      setRoot(result.path);
                      setDirty(true);
                    }
                  })
                }
              >
                {i18nText('选择本地目录')}
              </button>
              <button
                className="button secondary"
                disabled={busy || !name.trim() || !root}
                onClick={() => void save()}
              >
                {i18nText('保存同步方案')}
              </button>
              {profileId && (
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      await storage.feature('sync:profiles-delete', {
                        id: profileId,
                      });
                      setProfiles((previous) => previous.filter((row) => row.id !== profileId));
                      choose('');
                      setMessage('同步方案已删除。');
                    })
                  }
                >
                  {i18nText('删除同步方案')}
                </button>
              )}
            </div>
          </details>
        </>
      ) : (
        <>
          <p className="selection-note">
            {i18nText('本地目录：')}
            {plan.root}
          </p>
          <strong>
            {plan.count}
            {i18nText(' 项待同步 · ')}
            {formatBytes(plan.size)}
          </strong>
          <div className="sync-plan">
            {plan.items.slice(0, 1000).map((item) => (
              <div key={item.relative}>
                <span>
                  {
                    {
                      create: i18nText('新增'),
                      update: i18nText('更新'),
                      skip: i18nText('跳过'),
                    }[item.action]
                  }
                </span>
                <code>{item.relative}</code>
                <small>{formatBytes(item.size)}</small>
              </div>
            ))}
          </div>
          {plan.items.length > 1000 && (
            <p className="selection-note">
              {i18nText('只显示前 1,000 项；统计与执行包含完整清单。')}
            </p>
          )}
          <label className="remember-field">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            {i18nText('确认同步以上差异，允许替换标记为「更新」的文件')}
          </label>
          {executing && progress && (
            <p role="status">
              {i18nText('已处理 ')}
              {progress.completed + progress.failed + progress.cancelled} / {progress.total}
              {i18nText(' 项 · ')}
              {progress.failed}
              {i18nText(' 项失败')}
            </p>
          )}
          <div className="feature-actions">
            <button className="button secondary" disabled={busy} onClick={() => setPlan(undefined)}>
              {i18nText('重新比较')}
            </button>
            <button
              className="button primary"
              disabled={busy || !confirmed || !plan.count}
              onClick={() => {
                setExecuting(true);
                void act(async () => {
                  const result = await storage.feature<{
                    completed: number;
                    failed: number;
                    skipped: number;
                    cancelled: number;
                    remaining: number;
                  }>('sync:execute', {
                    planId: plan.id,
                  });
                  setPlan(undefined);
                  onChanged();
                  setMessage(
                    `同步已处理：${result.completed} 项完成，${result.failed} 项失败，${result.skipped} 项跳过，${result.cancelled} 项取消，${result.remaining} 项未执行。请在传输中心查看明细。`,
                  );
                }).finally(() => setExecuting(false));
              }}
            >
              {executing ? i18nText('同步中…') : i18nText('执行同步')}
            </button>
            {executing && (
              <button
                className="button secondary"
                onClick={() =>
                  void storage
                    .feature('sync:cancel', {
                      planId: plan.id,
                    })
                    .catch((error) => setError(error.message))
                }
              >
                {i18nText('取消剩余同步')}
              </button>
            )}
          </div>
        </>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {i18nText(error)}
        </p>
      )}
      {message && (
        <p className="inline-success" role="status">
          {i18nText(message)}
        </p>
      )}
      <div className="modal-footer right">
        <button className="button secondary" disabled={busy && !executing} onClick={onClose}>
          {executing ? i18nText('后台执行') : i18nText('关闭')}
        </button>
      </div>
    </Modal>
  );
}
