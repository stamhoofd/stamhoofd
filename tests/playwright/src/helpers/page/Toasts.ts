import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

export async function dismissToasts(page: Page) {
    const items = page.locator('.toast-view');
    // From last to first: a toast that is already closing can disappear in the meantime, which shifts the ones after it
    for (let i = await items.count() - 1; i >= 0; i--) {
        await items.nth(i).click({ timeout: 1_000 }).catch(() => {
            // Already gone
        });
    }
}

export async function clickEvenIfCoveredByToast(page: Page, element: Locator) {
    await expect(element).toBeAttached();
    try {
        await element.click({ timeout: 3_000 });
    } catch (e) {
        await dismissToasts(page);
        await element.click();
    }
}
