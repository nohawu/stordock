import { test, expect, type Page } from '@playwright/test';

async function installMockDesk(page: Page, withConnections = true) {
  await page.addInitScript((seeded: boolean) => {
    const connections = seeded
      ? [
          {
            id: 'conn-1',
            name: 'Production OSS',
            provider: 'aliyun',
            region: 'cn-hangzhou',
            endpoint: '',
            bucket: '',
            accessKeyId: 'AK-PROD',
            hasSecret: true,
            color: 'red',
            customDomain: 'https://cdn.example.com',
          },
        ]
      : [];
    const buckets: Record<string, { name: string; region: string }[]> = {
      'conn-1': [
        { name: 'prod-assets', region: 'cn-hangzhou' },
        { name: 'logs-archive', region: 'cn-hangzhou' },
      ],
    };
    const objects: Record<string, unknown[]> = {
      'prod-assets/': [
        {
          key: 'docs/',
          name: 'docs',
          kind: 'folder',
          size: 0,
          lastModified: '',
          storageClass: '',
        },
        {
          key: 'config.json',
          name: 'config.json',
          kind: 'file',
          size: 46,
          lastModified: '2026-12-01T10:30:00.000Z',
          storageClass: 'Standard',
          etag: '"etag-config-1"',
        },
        {
          key: 'bundle.zip',
          name: 'bundle.zip',
          kind: 'file',
          size: 2048,
          lastModified: '2026-12-02T08:15:00.000Z',
          storageClass: 'IA',
          etag: '"etag-zip-1"',
        },
      ],
      'prod-assets/docs/': [
        {
          key: 'docs/guide.md',
          name: 'guide.md',
          kind: 'file',
          size: 28,
          lastModified: '2026-12-02T09:00:00.000Z',
          storageClass: 'Standard',
          etag: '"etag-md-1"',
        },
      ],
    };
    const profiles = [
      {
        id: 'prof-1',
        name: '办公室代理',
        type: 'socks5',
        host: '127.0.0.1',
        port: 1080,
        username: '',
        hasPassword: false,
      },
    ];
    let prefs = {
      notifications: true,
      notificationsSupported: true,
      locale: 'zh-CN',
      minimizeToTray: false,
    };
    let network = { mode: 'direct', proxyUrl: '', username: '', caPath: '', hasPassword: false };

    (window as unknown as Record<string, unknown>).ossDesk = {
      platform: 'win32',
      writeClipboardText: async (text: string) => {
        (window as unknown as Record<string, unknown>).__copied = text;
      },
      setAppearance: async () => {},
      filePath: (file: File) => file.name,
      connections: async () => connections,
      saveConnection: async (input: Record<string, unknown>) => ({
        ...input,
        id: 'conn-new',
        hasSecret: true,
      }),
      testConnection: async () => ({ buckets: [{ name: 'test-bucket', region: 'us-east-1' }] }),
      removeConnection: async () => {},
      buckets: async (id: string) => buckets[id] || [],
      list: async (req: { bucket: string; prefix: string }) => ({
        objects: objects[`${req.bucket}/${req.prefix}`] || [],
        scanned: (objects[`${req.bucket}/${req.prefix}`] || []).length,
      }),
      preview: async (_id: string, _bucket: string, obj: { key: string; size: number }) => {
        if (obj.key === 'config.json') {
          return {
            kind: 'text',
            content: '{"service":"stordock","version":"1.0.0"}',
            size: obj.size,
            etag: '"etag-config-1"',
          };
        }
        return { kind: 'unsupported', size: obj.size };
      },
      objectInfo: async (_id: string, _bucket: string, key: string) => ({
        size: key === 'config.json' ? 46 : 2048,
        lastModified: '2026-12-01T10:30:00.000Z',
        etag: '"etag-config-1"',
        storageClass: 'Standard',
        contentType: key.endsWith('.json') ? 'application/json' : 'application/zip',
        cacheControl: 'max-age=3600',
        metadata: { env: 'prod' },
      }),
      signedUrl: async (_id: string, bucket: string, key: string, expires: number) => ({
        url: `https://${bucket}.oss-cn-hangzhou.aliyuncs.com/${key}?expires=${expires}`,
        expiresAt: Date.now() + expires * 1000,
      }),
      pickUpload: async () => [],
      upload: async () => ({ completed: 0, failed: 0, skipped: 0, cancelled: 0 }),
      download: async () => {},
      createFolder: async () => {},
      prepareOperation: async () => ({ id: 'plan-1', count: 1, size: 46 }),
      executeOperation: async () => ({
        id: 'tx-1',
        name: 'config.json',
        direction: 'copy',
        status: 'completed',
        progress: 100,
        size: 46,
        bucket: 'prod-assets',
        startedAt: Date.now(),
      }),
      cancelTransfer: async () => {},
      pauseTransfer: async () => {},
      listTransfers: async () => [],
      getTransferConcurrency: async () => 3,
      setTransferConcurrency: async (v: number) => v,
      revealTransfer: async () => {},
      retryTransfer: async () => {},
      clearTransfers: async () => {},
      onTransfer: () => () => {},
      onFeatureProgress: () => () => {},
      feature: async (action: string, input: Record<string, unknown> = {}) => {
        if (action === 'settings:preferences') {
          if (input.save) prefs = { ...prefs, ...input };
          return prefs;
        }
        if (action === 'settings:network') {
          if (input.save) network = { ...network, ...input };
          return network;
        }
        if (action === 'settings:proxy-profiles') {
          if (input.action === 'save') {
            const p = input.profile as Record<string, unknown>;
            const next = {
              id: (p.id as string) || `prof-${profiles.length + 1}`,
              name: String(p.name || 'Proxy'),
              type: String(p.type || 'socks5'),
              host: String(p.host || '127.0.0.1'),
              port: Number(p.port || 1080),
              username: String(p.username || ''),
              hasPassword: Boolean(p.password || p.hasPassword),
            };
            const idx = profiles.findIndex((item) => item.id === next.id);
            if (idx >= 0) profiles[idx] = next;
            else profiles.push(next);
            return { profile: next, profiles: [...profiles] };
          }
          if (input.action === 'delete') {
            const idx = profiles.findIndex((item) => item.id === input.id);
            if (idx >= 0) profiles.splice(idx, 1);
            return { profiles: [...profiles] };
          }
          if (input.action === 'test') return { ok: true, latencyMs: 5 };
          return { profiles: [...profiles] };
        }
        if (action === 'object:preview-zip') {
          return {
            entries: [
              { name: 'dist/', directory: true, compressedSize: 0, uncompressedSize: 0, method: 0 },
              {
                name: 'dist/index.html',
                directory: false,
                compressedSize: 420,
                uncompressedSize: 1200,
                method: 8,
              },
            ],
            totalEntries: 2,
            totalUncompressed: 1200,
            totalCompressed: 420,
            truncated: false,
          };
        }
        if (action === 'updates:action') {
          return { status: 'development', currentVersion: '1.0.0' };
        }
        return {};
      },
    };
  }, withConnections);
}

test('clean welcome workspace with zero demo artifacts, cloud vendor presets, and DBX proxy profiles', async ({
  page,
}) => {
  await installMockDesk(page, false);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '连接你的云端空间' })).toBeVisible();
  await expect(page.getByText('设计工作空间')).toHaveCount(0);
  await expect(page.getByText('浏览演示空间')).toHaveCount(0);

  // Prominent topbar New Connection button opens Cloud Vendors vs Custom dialog
  await page.locator('.topbar-new-connection').click();
  await expect(page.getByRole('button', { name: '云厂商', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: '阿里云 OSS', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'AWS S3', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cloudflare R2', exact: true })).toBeVisible();

  // Switch to AWS S3 preset and verify default no-proxy selector in Advanced
  await page.getByRole('button', { name: 'AWS S3', exact: true }).click();
  await page.getByLabel('Region', { exact: true }).fill('ap-northeast-1');
  await expect(page.getByRole('textbox', { name: 'Endpoint', exact: true })).toHaveValue(
    'https://s3.ap-northeast-1.amazonaws.com',
  );
  await page.getByRole('button', { name: '高级配置', exact: true }).click();
  await expect(page.getByRole('combobox', { name: '连接代理模式' })).toHaveValue('direct');

  // Switch to Custom S3 mode
  await page.getByRole('button', { name: '自定义', exact: true }).click();
  await expect(page.getByRole('combobox', { name: '访问方式' })).toHaveValue('path');
  await page.getByRole('button', { name: '关闭弹窗', exact: true }).click();

  // Open Settings -> Network -> DBX-style Proxy Profiles
  await page.getByRole('button', { name: '偏好设置' }).click();
  await page.getByRole('button', { name: '网络设置', exact: true }).click();
  await expect(page.getByRole('option', { name: /办公室代理/ })).toBeVisible();
  await page.getByRole('button', { name: '测试', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('5 ms');
});

test('workspace browsing, syntax preview, ZIP directory, flyout submenu, split pane, i18n, and narrow layout', async ({
  page,
}) => {
  await installMockDesk(page, true);
  await page.goto('/');

  // Expand connection & open bucket
  await page.locator('.connection-expand').filter({ hasText: 'Production OSS' }).click();
  await page
    .locator('.connection-tree')
    .getByRole('button', { name: 'prod-assets', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'config.json', exact: true })).toBeVisible();

  // Click config.json -> syntax-highlighted text preview & object info
  await page.getByRole('button', { name: 'config.json', exact: true }).click();
  await expect(page.locator('.text-preview')).toHaveText(
    '{"service":"stordock","version":"1.0.0"}',
  );
  await expect(page.locator('.text-preview .tok-key').first()).toBeVisible();

  // Click bundle.zip -> online ZIP central directory preview
  await page.getByRole('button', { name: 'bundle.zip', exact: true }).click();
  await page.getByRole('button', { name: '查看压缩包内容', exact: true }).click();
  await expect(page.locator('.zip-preview')).toContainText('dist/index.html');

  // Right-click menu -> Copy Link popped-out secondary submenu
  await page.locator('[data-object-key="config.json"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '复制链接' }).hover();
  await expect(page.locator('.context-submenu')).toBeVisible();
  await page.getByRole('menuitem', { name: 'HTTP', exact: true }).click();
  expect(
    await page.evaluate(() => (window as unknown as Record<string, unknown>).__copied),
  ).toContain('prod-assets.oss-cn-hangzhou.aliyuncs.com/config.json');

  // Split pane toggle
  await page.getByRole('button', { name: '分屏视图', exact: true }).click();
  await expect(page.getByLabel('右侧面板', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '分屏视图', exact: true }).click();

  // Narrow viewport 960x640 layout check (zero toolbar horizontal overflow)
  await page.setViewportSize({ width: 960, height: 640 });
  await page.getByRole('button', { name: '关闭预览' }).click();
  const overflow = await page.evaluate(() =>
    ['.path-toolbar', '.file-toolbar'].some((sel) => {
      const el = document.querySelector(sel);
      return el ? el.scrollWidth > el.clientWidth + 2 : false;
    }),
  );
  expect(overflow).toBe(false);

  // Language switch to English
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: '偏好设置' }).click();
  await page.getByRole('combobox', { name: '界面语言' }).selectOption('en-US');
  await expect(page.getByRole('heading', { name: 'Preferences' })).toBeVisible();
});
