import type { Locator, Page } from '@playwright/test';

const names: Record<string, string> = {
    BE: 'België',
    FR: 'Frankrijk',
};

/** Chooses a country in the CountryInput inside the scope. */
export async function selectCountry(page: Page, scope: Locator | Page, country: string) {
    await scope.getByTestId('country-select').click();
    await page.getByRole('option', { name: names[country] }).click();
}
