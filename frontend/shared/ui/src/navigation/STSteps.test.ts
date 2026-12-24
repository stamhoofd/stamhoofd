import '@stamhoofd/scss/base/reset.scss';
import { expect, onTestFinished, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, nextTick } from 'vue';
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

test('pressing the button again closes the menu', async () => {
    const { screen } = renderSteps({ width: 200 });
    const menu = screen.getByTestId('steps-menu');
    await expect.element(screen.getByTestId('steps-compact')).toBeVisible();
    (screen.getByTestId('steps-compact').element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    await expect.element(menu).toBeVisible();
    await userEvent.keyboard('{Enter}');
    await expect.element(menu).not.toBeVisible();
});

test('a click keeps the menu open that the mouse already opened', async () => {
    const { screen } = renderSteps({ width: 200 });
    const menu = screen.getByTestId('steps-menu');
    await screen.getByTestId('steps-compact').hover();
    await expect.element(menu).toBeVisible();
    await screen.getByTestId('steps-compact').click();
    await expect.element(menu).toBeVisible();

    // Older browsers don't send a pointer event
    const button = screen.getByTestId('steps-compact').element() as HTMLElement;
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    await nextTick();
    await expect.element(menu).toBeVisible();
    button.focus();
    await userEvent.keyboard('{Enter}');
    await expect.element(menu).not.toBeVisible();
});

test('only shows the number of the step in a browser without popovers', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'showPopover')!;
    Object.defineProperty(HTMLElement.prototype, 'showPopover', { value: undefined, configurable: true });
    onTestFinished(() => {
        Object.defineProperty(HTMLElement.prototype, 'showPopover', descriptor);
    });
    const { screen } = renderSteps({ width: 200 });
    await expect.element(screen.getByTestId('steps-compact')).toBeVisible();
    expect(screen.getByTestId('steps-menu').query()).toBeNull();
    // The titles stay in the page to measure them, but nobody can reach them
    expect(screen.getByRole('button').query()).toBeNull();
});
