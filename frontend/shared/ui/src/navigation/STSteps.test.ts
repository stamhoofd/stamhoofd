import '@stamhoofd/scss/base/reset.scss';
import { expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STSteps from './STSteps.vue';

const titles = ['Gegevens', 'Website', 'Betaalmethodes', 'Rekening'];

function renderSteps({ current = 1, canContinue = false, width = 700 } = {}) {
    const onSelect = vi.fn();
    const screen = render(() => h('div', { style: `width: ${width}px` }, [
        h(STSteps, { titles, current, canContinue, onSelect }),
    ]));
    return { screen, onSelect };
}

test('only the previous steps can be clicked', async () => {
    const { screen, onSelect } = renderSteps();
    await expect.element(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByRole('button').elements().map(e => e.textContent?.trim())).toEqual(['Gegevens']);
    expect(screen.container.querySelector('[aria-current="step"]')?.textContent).toContain('Website');

    await screen.getByRole('button', { name: 'Gegevens' }).click();
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(0);
});

test('the next step can be clicked when the current one can continue', async () => {
    const { screen, onSelect } = renderSteps({ canContinue: true });
    await screen.getByRole('button', { name: 'Betaalmethodes' }).click();
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(2);
    expect(screen.getByRole('button', { name: 'Rekening' }).query()).toBeNull();
});

test('a menu lists the steps when the titles do not fit', async () => {
    const { screen, onSelect } = renderSteps({ width: 200 });
    const menu = screen.getByTestId('steps-menu');
    await expect.element(menu).not.toBeVisible();

    await screen.getByTestId('steps-compact').click();
    await expect.element(menu).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(menu).not.toBeVisible();

    await screen.getByTestId('steps-compact').click();
    await menu.getByRole('button', { name: 'Gegevens' }).click();
    await expect.element(menu).not.toBeVisible();
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(0);
});
