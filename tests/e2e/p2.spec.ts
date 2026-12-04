import { test, expect } from '@playwright/test';
test('language switches immediately and persists; filenames, object paths and confirmation tokens stay unchanged', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '偏好设置', exact: true }).click();
  await page.getByRole('combobox', { name: '界面语言', exact: true }).selectOption('en-US');
  await expect(page.getByRole('dialog')).toContainText('Preferences');
  await expect(page.getByRole('combobox', { name: 'Interface language', exact: true })).toHaveValue(
    'en-US',
  );
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Split view', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-US');
  await page.getByRole('button', { name: 'New file', exact: true }).click();
  await page.getByRole('textbox', { name: 'New filename', exact: true }).fill('保存');
  await page
    .getByRole('textbox', { name: 'Initial text for new file', exact: true })
    .fill('This is user content: 保存');
  await page.getByRole('button', { name: 'Create file', exact: true }).click();
  await expect(page.getByRole('button', { name: '保存', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.locator('.text-preview')).toContainText('This is user content: 保存');
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Preview operation scope', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm Delete', exact: true })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Delete confirmation', exact: true }).fill('删除');
  await page.getByRole('button', { name: 'Confirm Delete', exact: true }).click();
  await expect(page.getByRole('button', { name: '保存', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Split view', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-US');
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await page.getByRole('button', { name: 'Network settings', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText(
    'Network settings require the desktop client.',
  );
  await page.screenshot({ path: 'test-results/p2-english.png', animations: 'disabled' });
  await page.getByRole('button', { name: 'Appearance & language', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Interface language', exact: true })
    .selectOption('zh-CN');
  await expect(page.getByRole('dialog')).toContainText('偏好设置');
});
test('English command palette and storage class labels remain usable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('stordock-locale', 'en-US'));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
  await expect(page.locator('.storage-class').first()).toContainText('Standard storage');
  await page.getByRole('button', { name: /Quick jump/ }).click();
  await page.getByRole('textbox', { name: 'Find bucket', exact: true }).fill('theme');
  await expect(
    page.getByRole('button').filter({ has: page.locator('strong', { hasText: 'Change theme' }) }),
  ).toBeVisible();
  await page
    .getByRole('button')
    .filter({ has: page.locator('strong', { hasText: 'Change theme' }) })
    .click();
  await expect(page.getByRole('dialog')).toContainText('Appearance');
});
