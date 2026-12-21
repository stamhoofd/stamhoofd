import '@stamhoofd/scss/base/responsive-helpers.scss';
import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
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

test.each(['medium', 'small'] as const)('puts the dot on the %s icon when the text is hidden on a phone', async (size) => {
    const { innerWidth, innerHeight } = window;
    try {
        await page.viewport(390, 844);
        const screen = render(STFilterButton, { props: { active: true, size } });
        const button = screen.getByRole('button', { name: 'Filter' }).element();
        const icon = button.querySelector('.icon.filter')!.getBoundingClientRect();
        const dot = button.querySelector('.dot')!.getBoundingClientRect();
        const center = { x: dot.left + dot.width / 2, y: dot.top + dot.height / 2 };

        expect(center.x).toBeGreaterThan(icon.left + icon.width / 2);
        expect(center.x).toBeLessThanOrEqual(icon.right);
        expect(center.y).toBeGreaterThanOrEqual(icon.top);
        expect(center.y).toBeLessThan(icon.top + icon.height / 2);
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});
