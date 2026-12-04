import { test, expect } from '@playwright/test';
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
});

test('panels resize, reset, collapse and persist independently of viewport constraints', async ({
  page,
}) => {
  const sidebar = page.getByRole('separator', { name: '调整侧栏宽度' });
  const details = page.getByRole('separator', { name: '调整详情栏宽度' });
  const bounds = (await sidebar.boundingBox())!;
  await page.mouse.move(bounds.x + 2, bounds.y + 80);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 74, bounds.y + 80);
  await page.mouse.up();
  await expect(sidebar).toHaveAttribute('aria-valuenow', '320');
  await details.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(details).toHaveAttribute('aria-valuenow', '310');
  await page.reload();
  await expect(sidebar).toHaveAttribute('aria-valuenow', '320');
  await expect(details).toHaveAttribute('aria-valuenow', '310');
  await sidebar.dblclick();
  await expect(sidebar).toHaveAttribute('aria-valuenow', '248');
  await page.getByRole('button', { name: '折叠侧栏', exact: true }).click();
  await expect(page.locator('.sidebar')).toBeHidden();
  await page.reload();
  await expect(page.locator('.sidebar')).toBeHidden();
  await page.getByRole('link', { name: 'StorDock 首页' }).click();
  await page.keyboard.press('Control+b');
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.setViewportSize({ width: 800, height: 940 });
  const explorer = (await page.locator('.explorer').boundingBox())!;
  expect(explorer.width).toBeGreaterThanOrEqual(420);
});

test('bookmarks toggle and can be searched in the command palette', async ({ page }) => {
  await page.getByRole('button', { name: 'images', exact: true }).dblclick();
  await page.getByRole('button', { name: '收藏当前路径', exact: true }).click();
  await expect(page.getByRole('button', { name: '取消收藏当前路径', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: '上一级', exact: true }).click();
  await page.keyboard.press('Control+k');
  await page.getByRole('textbox', { name: '查找存储桶' }).fill('images');
  await page
    .locator('.command-results button')
    .filter({ hasText: '收藏 · studio-assets/images/' })
    .click();
  await expect(page.getByRole('button', { name: 'morning-hills.svg', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '取消收藏当前路径', exact: true }).click();
  await expect(page.locator('.bookmark-row')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '收藏当前路径', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

test('command palette discovers saved connections that were never expanded', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).ossDesk = {
      platform: 'test',
      connections: async () => [
        {
          id: 'unopened',
          name: '未展开连接',
          provider: 's3',
          region: 'auto',
          endpoint: 'https://example.com',
          bucket: '',
          accessKeyId: '',
        },
      ],
      buckets: async () => [{ name: 'hidden-bucket', region: 'auto' }],
      listTransfers: async () => [],
      onTransfer: () => () => {},
      setAppearance: async () => {},
    };
  });
  await page.reload();
  await expect(page.locator('.connection-expand').filter({ hasText: '未展开连接' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('textbox', { name: '查找存储桶' }).fill('hidden-bucket');
  await expect(
    page.locator('.command-results button strong').filter({ hasText: /^hidden-bucket$/ }),
  ).toBeVisible();
});

test('KV editor validates duplicates, persists properties and supports JSON tags', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'README.md', exact: true }).click();
  await page.getByRole('button', { name: '管理属性、版本与归档', exact: true }).click();
  await page.getByRole('button', { name: '添加键值对', exact: true }).click();
  await page.getByRole('textbox', { name: '自定义元数据键 1', exact: true }).fill('project');
  await page.getByRole('textbox', { name: '自定义元数据值 1', exact: true }).fill('phase0');
  await page.getByRole('button', { name: '添加键值对', exact: true }).click();
  await page.getByRole('textbox', { name: '自定义元数据键 2', exact: true }).fill('PROJECT');
  await expect(page.locator('.kv-row .inline-error')).toHaveCount(2);
  await page.getByRole('button', { name: '删除自定义元数据行 2' }).click();
  await page.getByRole('button', { name: '保存属性', exact: true }).click();
  await expect(page.locator('dialog [role="status"]')).toContainText('对象属性已保存');
  await page.getByRole('button', { name: '标签', exact: true }).click();
  await page.getByRole('button', { name: 'JSON 模式', exact: true }).click();
  await page.getByRole('textbox', { name: '对象标签', exact: true }).fill('{"环境":"开发"}');
  await page.getByRole('button', { name: '保存标签', exact: true }).click();
  await expect(page.locator('dialog [role="status"]')).toContainText('对象标签已保存');
  await page.getByRole('button', { name: '表单模式', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '对象标签值 1', exact: true })).toHaveValue(
    '开发',
  );
  await page.getByRole('button', { name: '属性', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '自定义元数据值 1', exact: true })).toHaveValue(
    'phase0',
  );
});

test('system appearance follows OS changes and survives reload', async ({ page }) => {
  await page.getByRole('button', { name: '偏好设置', exact: true }).click();
  await page.getByRole('button', { name: '跟随系统', exact: true }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  expect(await page.evaluate(() => localStorage.getItem('ossdesk-theme'))).toBe('system');
});

test('object paste prefills the destination and requires plan confirmation', async ({ page }) => {
  await page.getByRole('button', { name: 'README.md', exact: true }).click();
  await page.keyboard.press('Control+c');
  await page.getByRole('button', { name: 'images', exact: true }).dblclick();
  await page.locator('[data-object-key]').first().focus();
  await page.evaluate(() =>
    document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, clipboardData: new DataTransfer() }),
    ),
  );
  await expect(page.getByRole('textbox', { name: '目标目录', exact: true })).toHaveValue('images/');
  await expect(page.getByRole('button', { name: 'README.md', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '统计操作范围', exact: true }).click();
  await expect(page.locator('.operation-summary')).toContainText('复制 1 个对象');
  await page.getByRole('button', { name: '确认复制', exact: true }).click();
  await expect(page.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
});

test('pasted files use upload confirmation and transfer search filters names and buckets', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'README.md', exact: true }).click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(['clipboard content'], 'pasted.txt', { type: 'text/plain' }));
    document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, clipboardData: data }),
    );
  });
  await expect(page.locator('dialog')).toContainText('pasted.txt');
  await page.getByRole('button', { name: '开始上传', exact: true }).click();
  await expect(page.getByRole('button', { name: 'pasted.txt', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '传输中心', exact: true }).click();
  await page.getByRole('textbox', { name: '搜索传输任务', exact: true }).fill('pasted');
  await expect(page.locator('.transfer-row')).toHaveCount(1);
  await page.getByRole('textbox', { name: '搜索传输任务', exact: true }).fill('no-match');
  await expect(page.locator('.transfer-row')).toHaveCount(0);
  await page.getByRole('textbox', { name: '搜索传输任务', exact: true }).fill('studio-assets');
  await expect(page.locator('.transfer-row')).toHaveCount(1);
});
