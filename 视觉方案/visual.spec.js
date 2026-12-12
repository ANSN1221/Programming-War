const { test, expect } = require('@playwright/test');

test.use({
  channel: 'chrome',
  viewport: { width: 1440, height: 900 },
  reducedMotion: 'reduce'
});

test('完整视觉流程与响应式检查', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const root = 'file:///F:/%E7%A8%8B%E5%BA%8F%E6%88%98%E4%BA%89/%E8%A7%86%E8%A7%89%E6%96%B9%E6%A1%88/';
  await page.goto(`${root}index.html`);
  await expect(page.locator('#screen-menu')).toBeVisible();

  await page.locator('.menu-topbar [data-open="assets"]').click();
  await expect(page.locator('#assets-dialog')).toBeVisible();
  await expect(page.locator('.icon-tile')).toHaveCount(36);
  await page.locator('[data-filter="card"]').click();
  await expect(page.locator('.icon-tile')).toHaveCount(6);
  await page.locator('[data-filter="all"]').click();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export-all').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('bit-deck-complete-icons.svg');
  await download.saveAs('F:/程序战争/视觉方案/bit-deck-icons.svg');
  await page.screenshot({ path: 'F:/程序战争/视觉方案/assets-desktop.png' });
  await page.locator('#assets-dialog [data-close]').click();

  await page.locator('.start-button').click();
  await expect(page.locator('#screen-battle')).toBeVisible();
  await page.screenshot({ path: 'F:/程序战争/视觉方案/battle-desktop.png' });
  await page.locator('[data-card="recursion"]').click();
  await expect(page.locator('#card-detail-dialog')).toBeVisible();
  await expect(page.locator('#detail-title')).toHaveText('递归打击');
  await expect(page.locator('#card-detail-dialog .detail-layout > .detail-info')).toBeVisible();
  await page.screenshot({ path: 'F:/程序战争/视觉方案/card-detail.png' });
  await page.locator('#add-to-queue').click();
  await expect(page.locator('#energy-value')).toHaveText('2');
  await expect(page.locator('#queue-count')).toHaveText('4 / 5');

  await page.locator('.battle-top-right [data-open="settings"]').click();
  await expect(page.locator('#settings-dialog')).toBeVisible();
  await page.locator('#volume-range').fill('55');
  await expect(page.locator('#volume-output')).toHaveText('55%');
  await page.locator('#settings-dialog .settings-done').click();

  await page.locator('#execute-button').click();
  await expect(page.locator('#screen-result')).toBeVisible({ timeout: 9000 });
  await expect(page.locator('#result-title')).toContainText('编译成功');
  await page.screenshot({ path: 'F:/程序战争/视觉方案/result-victory.png' });
  await page.locator('[data-result="lose"]').click();
  await expect(page.locator('#result-title')).toContainText('编译中断');
  await expect(page.locator('[data-result="lose"]')).toHaveClass(/active/);
  await expect(page.locator('[data-result="win"]')).not.toHaveClass(/active/);
  await page.screenshot({ path: 'F:/程序战争/视觉方案/result-defeat.png' });

  await page.locator('#screen-result [data-go="menu"]').first().click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'F:/程序战争/视觉方案/menu-mobile.png', fullPage: true });
  const menuOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(menuOverflow).toBeFalsy();
  await page.locator('.start-button').click();
  await page.screenshot({ path: 'F:/程序战争/视觉方案/battle-mobile.png', fullPage: true });
  const battleOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(battleOverflow).toBeFalsy();
  expect(errors).toEqual([]);
});
