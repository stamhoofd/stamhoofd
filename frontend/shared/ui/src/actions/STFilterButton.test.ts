import '@stamhoofd/scss/base/responsive-helpers.scss';
import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import STFilterButton from './STFilterButton.vue';

test('keeps a custom action labelled when the text is hidden', async () => {
    const { innerWidth, innerHeight } = window;
    try {
        await page.viewport(900, 1080);
        const screen = render(STFilterButton, { props: { label: 'Weergave', icon: 'sliders', active: true, activeDescription: 'Groepering actief' } });
        await expect.element(screen.getByText('Weergave')).toBeVisible();
        await page.viewport(390, 844);
        await expect.element(screen.getByText('Weergave')).not.toBeVisible();
        const button = screen.getByRole('button', { name: 'Weergave' }).element();
        expect(button.querySelector('.sliders')).toBeTruthy();
        expect(button.querySelector('.dot')).toBeTruthy();
        await expect.element(button).toHaveAccessibleDescription('Groepering actief');
        expect(button.querySelector('.dot')?.getAttribute('aria-hidden')).toBe('true');
        await screen.rerender({ active: false });
        await expect.element(button).not.toHaveAccessibleDescription();
        expect(button.querySelector('.dot')).toBeNull();
        await screen.rerender({ active: true });
        await expect.element(button).toHaveAccessibleDescription('Groepering actief');
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test('defaults to the translated Filter action and active description', async () => {
    const screen = render(STFilterButton);
    const button = screen.getByRole('button', { name: 'Filter' }).element();
    expect(button.querySelector('.icon.filter')).toBeTruthy();
    expect(button.querySelector('.dot')).toBeNull();
    await screen.rerender({ active: true });
    await expect.element(button).toHaveAccessibleDescription('Actief');
});

test('translates the active description unless the caller supplies one', async () => {
    const translate = vi.spyOn(I18nController.getI18n(), '$t').mockReturnValue('Active');
    try {
        const props: InstanceType<typeof STFilterButton>['$props'] = { label: 'View', active: true };
        const screen = render(STFilterButton, { props });
        const button = screen.getByRole('button', { name: 'View' });
        await expect.element(button).toHaveAccessibleDescription('Active');
        await screen.rerender({ activeDescription: 'Grouped by status' });
        await expect.element(button).toHaveAccessibleDescription('Grouped by status');
    } finally {
        translate.mockRestore();
    }
});
