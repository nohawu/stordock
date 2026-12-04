import { test, expect } from '@playwright/test';
import { minimalPdf } from '../pdf-fixture.cjs';
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
});
async function upload(page: any, name: string, content: Buffer | string, mimeType = 'text/plain') {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上传文件', exact: true }).click();
  await (
    await chooser
  ).setFiles({ name, mimeType, buffer: Buffer.isBuffer(content) ? content : Buffer.from(content) });
  await page.getByRole('button', { name: '开始上传', exact: true }).click();
  await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
}
test('Enter searches the entire current bucket from nested folders and returns files and directories', async ({
  page,
}) => {
  await page.evaluate(async () => {
    const modulePath = '/src/lib/demo.ts';
    const { demo, DEMO_ID } = await import(/* @vite-ignore */ modulePath);
    await demo.createFolder(DEMO_ID, 'studio-assets', 'brand/', 'needle-empty');
    await demo.upload(DEMO_ID, 'studio-assets', 'brand/needle-deep/', [
      { name: 'needle.txt', file: new File(['found'], 'needle.txt', { type: 'text/plain' }) },
    ]);
  });
  await page.getByRole('button', { name: 'images', exact: true }).dblclick();
  const search = page.getByRole('textbox', { name: '搜索文件' });
  await search.fill('needle');
  await search.press('Enter');
  await expect(page.getByRole('combobox', { name: '搜索范围' })).toHaveValue('bucket');
  await expect(
    page.getByRole('button', { name: 'brand/needle-deep/needle.txt', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'brand/needle-empty', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'brand/needle-deep', exact: true }).dblclick();
  await expect(page.getByRole('button', { name: 'needle.txt', exact: true })).toBeVisible();
  const sidebar = page.getByRole('textbox', { name: '搜索连接', exact: true });
  await sidebar.fill('guidelines');
  await sidebar.press('Enter');
  await expect(
    page.getByRole('button', { name: 'brand/guidelines.md', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('textbox', { name: '查找存储桶' }).fill('needle');
  await page
    .locator('.command-results button')
    .filter({ hasText: '搜索目录和文件：needle' })
    .click();
  await expect(
    page.getByRole('button', { name: 'brand/needle-deep/needle.txt', exact: true }),
  ).toBeVisible();
});
test('image lightbox supports navigation, zoom, rotation and dimensions', async ({ page }) => {
  await page.getByRole('button', { name: 'images', exact: true }).dblclick();
  await page.getByRole('button', { name: 'morning-hills.svg', exact: true }).click();
  await page.getByRole('button', { name: '打开图片灯箱' }).click();
  await expect(page.locator('dialog.lightbox-modal')).toBeVisible();
  await expect(page.locator('dialog .modal-heading')).toContainText('morning-hills.svg');
  await page.getByRole('button', { name: '放大图片', exact: true }).click();
  await expect(page.locator('.lightbox-canvas img')).toHaveAttribute('style', /scale\(1.25\)/);
  await page.getByRole('button', { name: '旋转图片', exact: true }).click();
  await expect(page.locator('.lightbox-canvas img')).toHaveAttribute('style', /rotate\(90deg\)/);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('dialog .modal-heading')).toContainText('quiet-afternoon.svg');
  await page.getByRole('button', { name: '适应窗口', exact: true }).click();
  await expect(page.locator('.lightbox-canvas img')).toHaveAttribute('style', /scale\(1\)/);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog')).toHaveCount(0);
});
test('Markdown renders safe nodes and CSV shows at most 200 parsed rows', async ({ page }) => {
  await upload(
    page,
    'safe-preview.md',
    '# Safe title\n\n**bold**\n<script>window.__executed=true</script>\n[unsafe](javascript:alert(1))\n[safe](https://example.com)',
  );
  await page.getByRole('button', { name: 'safe-preview.md', exact: true }).click();
  await page.getByRole('button', { name: '渲染', exact: true }).click();
  await expect(page.locator('.markdown-preview h1')).toHaveText('Safe title');
  await expect(page.locator('.markdown-preview script,.markdown-preview iframe')).toHaveCount(0);
  await expect(page.locator('.markdown-preview a')).toHaveCount(1);
  await expect(page.locator('.markdown-preview')).toContainText('<script>');
  expect(await page.evaluate(() => (window as any).__executed)).toBeUndefined();
  await upload(
    page,
    'table.csv',
    'name,value\n"quoted,name","line1\nline2"\n' +
      Array.from({ length: 300 }, (_, index) => `row${index},value${index}`).join('\n'),
    'text/csv',
  );
  await page.getByRole('button', { name: 'table.csv', exact: true }).click();
  await page.getByRole('button', { name: '表格（前 200 行）', exact: true }).click();
  await expect(page.locator('.csv-preview tr')).toHaveCount(200);
  await expect(page.locator('.csv-preview')).toContainText('quoted,name');
  await expect(page.locator('.csv-preview')).toContainText('line1\nline2');
});
test('text editor previews before saving and blocks stale ETags', async ({ page }) => {
  await page.getByRole('button', { name: 'README.md', exact: true }).click();
  await page.getByRole('button', { name: '编辑文本', exact: true }).click();
  await page.getByRole('textbox', { name: '在线文本内容' }).fill('updated UTF-8 中文');
  await page.getByRole('button', { name: '预览修改', exact: true }).click();
  await expect(page.getByRole('button', { name: '确认保存文本', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: /确认替换当前内容/ }).check();
  await page.getByRole('button', { name: '确认保存文本', exact: true }).click();
  await expect(page.locator('.preview-content .text-preview')).toHaveText('updated UTF-8 中文');
  await page.getByRole('button', { name: '编辑文本', exact: true }).click();
  await page.getByRole('textbox', { name: '在线文本内容' }).fill('must not overwrite');
  await page.getByRole('button', { name: '预览修改', exact: true }).click();
  await page.evaluate(async () => {
    const modulePath = '/src/lib/demo.ts';
    const { demo, DEMO_ID } = await import(/* @vite-ignore */ modulePath);
    await demo.upload(
      DEMO_ID,
      'studio-assets',
      '',
      [
        {
          name: 'README.md',
          file: new File(['changed elsewhere'], 'README.md', { type: 'text/plain' }),
        },
      ],
      'overwrite',
    );
  });
  await page.getByRole('checkbox', { name: /确认替换当前内容/ }).check();
  await page.getByRole('button', { name: '确认保存文本', exact: true }).click();
  await expect(page.locator('dialog [role="alert"]')).toContainText('已变化');
});
test('large logs expose bounded head and tail previews', async ({ page }) => {
  await upload(page, 'large.log', 'HEAD\n' + 'x'.repeat(1100000) + '\nTAIL');
  await page.getByRole('button', { name: 'large.log', exact: true }).click();
  await page.getByRole('button', { name: '预览末尾 64 KB（Tail）', exact: true }).click();
  await expect(page.locator('.preview-content .text-preview')).toContainText('TAIL');
  expect(
    (await page.locator('.preview-content .text-preview').textContent())!.length,
  ).toBeLessThanOrEqual(65536);
  await page.getByRole('button', { name: '预览开头 64 KB', exact: true }).click();
  await expect(page.locator('.preview-content .text-preview')).toContainText('HEAD');
});
test('PDF uses a local worker and canvas with no remote frame or script evaluation', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await upload(page, 'preview.pdf', minimalPdf(), 'application/pdf');
  await page.getByRole('button', { name: 'preview.pdf', exact: true }).click();
  await expect(page.locator('.pdf-preview')).toContainText('1 / 1');
  await expect
    .poll(() => page.locator('.pdf-preview canvas').evaluate((canvas: any) => canvas.width))
    .toBeGreaterThan(0);
  await expect(page.locator('.preview-content iframe')).toHaveCount(0);
  expect(errors).toEqual([]);
});
test('late log range responses cannot replace another object preview', async ({ page }) => {
  await upload(page, 'stale-A.log', 'A'.repeat(1100000));
  await upload(page, 'stale-B.log', 'B'.repeat(1100000));
  await page.evaluate(async () => {
    const modulePath = '/src/lib/storage.ts';
    const { storage } = await import(/* @vite-ignore */ modulePath);
    const original = storage.feature;
    storage.feature = (action: string, input: Record<string, unknown>) =>
      action === 'object:preview-range'
        ? new Promise((resolve) => {
            (window as any).__finishSegment = () =>
              resolve({
                kind: 'text',
                content: 'OLD-LOG-RESULT',
                size: 1100000,
                range: { start: 0, end: 65535 },
              });
          })
        : original(action, input);
  });
  await page.getByRole('button', { name: 'stale-A.log', exact: true }).click();
  await page.getByRole('button', { name: '预览末尾 64 KB（Tail）', exact: true }).click();
  await page.getByRole('button', { name: 'stale-B.log', exact: true }).click();
  await expect(page.locator('.inspector h3')).toContainText('stale-B.log');
  await page.evaluate(async () => {
    (window as any).__finishSegment();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(page.locator('.preview-content')).not.toContainText('OLD-LOG-RESULT');
  await expect(
    page.getByRole('button', { name: '预览末尾 64 KB（Tail）', exact: true }),
  ).toBeEnabled();
});
test('S3 presets fill defaults while preserving edited endpoint and credentials', async ({
  page,
}) => {
  await page.getByRole('button', { name: '新建存储连接', exact: true }).click();
  await page.getByRole('button', { name: 'S3 兼容', exact: true }).click();
  await page.getByRole('textbox', { name: 'Access Key ID', exact: true }).fill('keep-id');
  await page.getByRole('button', { name: 'AWS S3', exact: true }).click();
  await page.getByLabel('Region', { exact: true }).fill('ap-northeast-1');
  await expect(page.getByRole('textbox', { name: 'Endpoint', exact: true })).toHaveValue(
    'https://s3.ap-northeast-1.amazonaws.com',
  );
  await page
    .getByRole('textbox', { name: 'Endpoint', exact: true })
    .fill('https://custom.example.com');
  await page.getByLabel('Region', { exact: true }).fill('us-east-2');
  await expect(page.getByRole('textbox', { name: 'Endpoint', exact: true })).toHaveValue(
    'https://custom.example.com',
  );
  await page.getByRole('button', { name: 'Cloudflare R2', exact: true }).click();
  await page.getByRole('textbox', { name: 'R2 Account ID', exact: true }).fill('a'.repeat(32));
  await expect(page.getByRole('textbox', { name: 'Endpoint', exact: true })).toHaveValue(
    `https://${'a'.repeat(32)}.r2.cloudflarestorage.com`,
  );
  await expect(page.getByRole('textbox', { name: 'Access Key ID', exact: true })).toHaveValue(
    'keep-id',
  );
  await expect(page.getByRole('combobox', { name: '访问方式', exact: true })).toHaveValue('path');
  await page.getByRole('button', { name: 'MinIO / RustFS', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /允许 HTTP 连接/ })).not.toBeChecked();
});
