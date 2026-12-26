import type { Page } from '@playwright/test';

/** Chooses an action from the menu (…) of the view on top. */
export async function chooseViewAction(page: Page, name: string) {
    await page.getByTestId('view-actions-more').filter({ visible: true }).last().click();
    await page.getByTestId('context-menu-item-title').filter({ hasText: name }).click();
}
