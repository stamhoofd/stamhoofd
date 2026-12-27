import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

const names: Record<string, string> = {
    BE: 'België',
    FR: 'Frankrijk',
};

/** Chooses a country in the CountryInput inside the scope. */
export async function selectCountry(page: Page, scope: Locator | Page, country: string) {
    const name = names[country];
    if (!name) {
        throw new Error('Add the name of country ' + country);
    }
    await scope.getByTestId('country-select').click();
    await page.getByRole('option', { name }).click();
    // The menu is still there while it closes
    await expect(page.getByRole('option', { name })).toHaveCount(0);
}
