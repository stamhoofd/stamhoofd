import '@stamhoofd/scss/base/responsive-helpers.scss';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import STFilterButton from './STFilterButton.vue';

test('keeps a custom action labelled when the text is hidden', async () => {
    const { innerWidth, innerHeight } = window;
    try {
        await page.viewport(900, 1080);
        const screen = render(STFilterButton, { props: { label: 'Weergave', icon: 'sliders', active: true } });
        await expect.element(screen.getByText('Weergave')).toBeVisible();
        await page.viewport(390, 844);
        await expect.element(screen.getByText('Weergave')).not.toBeVisible();
        const button = screen.getByRole('button', { name: 'Weergave' }).element();
        expect(button.querySelector('.sliders')).toBeTruthy();
        expect(button.querySelector('.dot')).toBeTruthy();
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test('defaults to the translated Filter action without a dot', () => {
    const screen = render(STFilterButton);
    const button = screen.getByRole('button', { name: 'Filter' }).element();
    expect(button.querySelector('.icon.filter')).toBeTruthy();
    expect(button.querySelector('.dot')).toBeNull();
});
