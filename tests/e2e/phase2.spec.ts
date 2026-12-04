import { test, expect } from '@playwright/test';
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
});
test('same bucket tabs have unique IDs, independent paths and v2 persistence', async ({ page }) => {
  await page.locator('.workspace-tab').first().click({ button: 'right' });
  await page.getByRole('button', { name: '复制标签', exact: true }).click();
  await expect(page.locator('.workspace-tab')).toHaveCount(2);
  await page.getByRole('button', { name: 'brand', exact: true }).dblclick();
  await expect(page.locator('.workspace-tab.active')).toContainText('studio-assets / brand');
  await page.locator('.workspace-tab .tab-main').first().click();
  await expect(page.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.workspace-tab')).toHaveCount(2);
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('stordock-workspace-v2')!),
  );
  expect(new Set(saved.tabs.map((tab: { id: string }) => tab.id)).size).toBe(2);
  await page.locator('.workspace-tab').first().click({ button: 'right' });
  await page.getByRole('button', { name: '关闭右侧标签', exact: true }).click();
  await expect(page.locator('.workspace-tab')).toHaveCount(1);
  await page.getByRole('button', { name: '新建目录标签', exact: true }).click();
  await page
    .locator('dialog')
    .getByRole('button')
    .filter({ has: page.locator('strong', { hasText: 'studio-assets' }) })
    .click();
  await expect(page.locator('.workspace-tab')).toHaveCount(2);
});
test('split panes navigate independently and drag copy/move always asks for confirmation', async ({
  page,
}) => {
  await page.getByRole('button', { name: '分屏视图', exact: true }).click();
  const left = page.getByLabel('左侧面板', { exact: true }),
    right = page.getByLabel('右侧面板', { exact: true });
  await expect(right.getByRole('button', { name: 'images', exact: true })).toBeVisible();
  await right.getByRole('button', { name: 'images', exact: true }).dblclick();
  await expect(page.getByLabel('右侧目录路径', { exact: true })).toHaveValue('images/');
  await expect(left.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
  await left
    .locator('[data-object-key="README.md"]')
    .dragTo(page.getByLabel('右侧文件列表', { exact: true }));
  await expect(page.getByRole('dialog')).toContainText('复制对象');
  await expect(page.getByLabel('目标目录', { exact: true })).toHaveValue('images/');
  await page.getByRole('button', { name: '统计操作范围', exact: true }).click();
  await expect(page.locator('.operation-summary')).toContainText('复制 1 个对象');
  await page.getByRole('button', { name: '确认复制', exact: true }).click();
  await expect(right.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
  await expect(left.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
  const from = (await left.locator('[data-object-key="release-notes.md"]').boundingBox())!,
    to = (await page.getByLabel('右侧文件列表', { exact: true }).boundingBox())!;
  await page.mouse.move(from.x + 80, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 100, from.y + from.height / 2, { steps: 5 });
  await page.keyboard.down('Shift');
  await page.mouse.move(to.x + 70, to.y + 160, { steps: 10 });
  await page.mouse.move(to.x + 80, to.y + 165);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(page.getByRole('dialog')).toContainText('移动对象');
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await page.reload();
  await expect(page.getByLabel('右侧目录路径', { exact: true })).toHaveValue('images/');
  await page.getByRole('button', { name: '分屏视图', exact: true }).click();
  await expect(right).toHaveCount(0);
});
test('10,000 loaded objects render a bounded number of rows and keyboard End follows selection in both layouts', async ({
  page,
}) => {
  await page.evaluate(async () => {
    const modulePath = '/src/lib/demo.ts';
    const { demo } = await import(/* @vite-ignore */ modulePath);
    demo.list = async () => ({
      objects: Array.from({ length: 10000 }, (_, index) => ({
        key: `file-${String(index).padStart(5, '0')}.txt`,
        name: `file-${String(index).padStart(5, '0')}.txt`,
        kind: 'file',
        size: index,
        lastModified: '2026-12-01T00:00:00Z',
        storageClass: 'Standard',
      })),
    });
  });
  await page.getByRole('button', { name: '刷新文件', exact: true }).click();
  await expect(page.locator('.filter-tabs')).toContainText('10000');
  expect(await page.locator('[data-object-key]').count()).toBeLessThan(100);
  await page.getByLabel('文件列表', { exact: true }).focus();
  await page.keyboard.press('End');
  await expect(page.locator('[data-object-key="file-09999.txt"]')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('Control+a');
  await expect(page.locator('.selection-bar')).toContainText('10000');
  await page.getByRole('button', { name: '取消选择', exact: true }).click();
  await page.getByRole('button', { name: '网格视图', exact: true }).click();
  await page.getByLabel('文件列表', { exact: true }).focus();
  await page.keyboard.press('Home');
  await expect(page.locator('[data-object-key="file-00000.txt"]')).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.locator('[data-object-key="file-09999.txt"]')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(await page.locator('[data-object-key]').count()).toBeLessThan(200);
});
test('column visibility and widths persist; prefix search is case-sensitive and advanced filters limit loaded files', async ({
  page,
}) => {
  await page.getByRole('button', { name: '显示列', exact: true }).click();
  await page
    .locator('.columns-control')
    .getByRole('checkbox', { name: 'ETag', exact: true })
    .check();
  await expect(page.locator('th.etag-column')).toBeVisible();
  await page.getByRole('button', { name: '显示列', exact: true }).click();
  const resize = page.getByRole('separator', { name: '调整文件名称列宽', exact: true });
  await resize.focus();
  await page.keyboard.press('ArrowRight');
  await expect(resize).toHaveAttribute('aria-valuenow', '340');
  await page.reload();
  await expect(page.locator('th.etag-column')).toBeVisible();
  await expect(resize).toHaveAttribute('aria-valuenow', '340');
  await page.getByLabel('搜索范围', { exact: true }).selectOption('prefix');
  const search = page.getByRole('textbox', { name: '搜索文件', exact: true });
  await search.fill('REA');
  await search.press('Enter');
  await expect(page.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'release-notes.md', exact: true })).toHaveCount(0);
  await search.fill('rea');
  await search.press('Enter');
  await expect(page.locator('.large-empty')).toContainText('没有找到匹配文件');
  await page.getByRole('button', { name: '清除搜索', exact: true }).click();
  await page.getByRole('button', { name: /高级筛选/ }).click();
  await page.getByLabel('筛选扩展名', { exact: true }).fill('.json');
  await expect(page.getByRole('button', { name: 'design-tokens.json', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'README.md', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '清除高级筛选', exact: true }).click();
});
test('folder statistics, no-overwrite file creation and confirmed recursive batch edit work in the demo', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'images', exact: true }).click();
  await page.getByRole('button', { name: '计算文件夹大小', exact: true }).click();
  await expect(page.locator('.folder-stats')).toContainText('统计完成');
  await page.getByRole('button', { name: '新建文件', exact: true }).click();
  await page.getByLabel('新文件名', { exact: true }).fill('created.txt');
  await page.getByLabel('新文件初始文本', { exact: true }).fill('new content');
  await page.getByRole('button', { name: '创建文件', exact: true }).click();
  await expect(page.getByRole('button', { name: 'created.txt', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '新建文件', exact: true }).click();
  await page.getByLabel('新文件名', { exact: true }).fill('created.txt');
  await page.getByRole('button', { name: '创建文件', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('同名');
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await page.getByRole('button', { name: 'created.txt', exact: true }).click();
  await page.getByRole('button', { name: '批量修改', exact: true }).click();
  await page.getByRole('checkbox', { name: '设置 Cache-Control（留空清除）', exact: true }).check();
  await page.getByLabel('批量 Cache-Control', { exact: true }).fill('max-age=120');
  await page.getByRole('button', { name: '预览批量修改', exact: true }).click();
  await expect(page.getByRole('button', { name: '确认批量修改', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: '确认修改以上对象', exact: true }).check();
  await page.getByRole('button', { name: '确认批量修改', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('1 项完成');
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  const info = await page.evaluate(async () => {
    const p = '/src/lib/demo.ts';
    const { demo } = await import(/* @vite-ignore */ p);
    return demo.objectInfo('demo-studio', 'studio-assets', 'created.txt');
  });
  expect(info.cacheControl).toBe('max-age=120');
});
test('auto loading is opt-in and scanning search retains manual pagination', async ({ page }) => {
  await page.evaluate(async () => {
    const p = '/src/lib/demo.ts';
    const { demo } = await import(/* @vite-ignore */ p);
    (window as any).__pages = [];
    demo.list = async (request: any) => {
      (window as any).__pages.push(request);
      return {
        objects: Array.from({ length: 80 }, (_, index) => ({
          key: `${request.cursor ? 'b' : 'a'}-${index}.txt`,
          name: `${request.cursor ? 'b' : 'a'}-${index}.txt`,
          kind: 'file',
          size: 1,
          lastModified: '',
          storageClass: 'Standard',
        })),
        cursor: request.cursor ? undefined : 'next',
      };
    };
  });
  await page.getByRole('button', { name: '刷新文件', exact: true }).click();
  await page.getByLabel('文件列表', { exact: true }).evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(page.locator('.filter-tabs')).toContainText('80');
  await page.getByRole('button', { name: '偏好设置', exact: true }).click();
  await page.getByRole('button', { name: '浏览与通知', exact: true }).click();
  await page.getByRole('switch', { name: '触底自动加载', exact: true }).click();
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await page.getByLabel('文件列表', { exact: true }).evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.getByLabel('文件列表', { exact: true }).evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(page.locator('.filter-tabs')).toContainText('160');
  await page.getByLabel('搜索范围', { exact: true }).selectOption('bucket');
  await page.getByLabel('搜索文件', { exact: true }).fill('a');
  await page.getByLabel('搜索文件', { exact: true }).press('Enter');
  await expect(page.locator('.filter-tabs')).toContainText('80');
  await page.getByLabel('文件列表', { exact: true }).evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await page.waitForTimeout(250);
  await expect(page.locator('.filter-tabs')).toContainText('80');
});
