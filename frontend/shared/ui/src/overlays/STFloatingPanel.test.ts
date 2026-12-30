import '@stamhoofd/scss/base/reset.scss';
import '@stamhoofd/scss/components/buttons.scss';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STButton from '../actions/STButton.vue';
import STFloatingPanel from './STFloatingPanel.vue';

function renderAbovePlan(clickThrough: boolean) {
    const onPlan = vi.fn();
    const onButton = vi.fn();
    const screen = render(() => h('div', { style: 'position: relative; width: 500px; height: 200px' }, [
        h('div', { style: 'position: absolute; inset: 0', onClick: onPlan }),
        h(STFloatingPanel, { clickThrough, style: 'position: absolute; top: 20px; left: 20px' }, {
            default: () => 'Klik op elke hoek',
            actions: () => [
                h(STButton, { size: 'small' }, () => 'Klaar'),
                h(STButton, { variant: 'text', size: 'small', onClick: onButton }, () => 'Annuleren'),
            ],
        }),
    ]));
    // Click what is really there, like a mouse
    const clickAt = (x: number, y: number) => (document.elementFromPoint(x, y) as HTMLElement).click();
    const clickText = () => {
        const { x, y, width, height } = screen.getByText('Klik op elke hoek').element().getBoundingClientRect();
        clickAt(x + width / 2, y + height / 2);
    };
    const clickBetweenButtons = () => {
        const { right, y, height } = screen.getByRole('button', { name: 'Klaar' }).element().getBoundingClientRect();
        clickAt(right + 2, y + height / 2);
    };
    return { screen, onPlan, onButton, clickText, clickBetweenButtons };
}

test('a click next to the buttons reaches the plan below a click-through panel', async () => {
    const { screen, onPlan, onButton, clickText, clickBetweenButtons } = renderAbovePlan(true);
    clickText();
    clickBetweenButtons();
    expect(onPlan).toHaveBeenCalledTimes(2);

    await screen.getByRole('button', { name: 'Annuleren' }).click();
    expect(onButton).toHaveBeenCalledOnce();
    expect(onPlan).toHaveBeenCalledTimes(2);
});

test('a panel keeps clicks by default', () => {
    const { onPlan, clickText } = renderAbovePlan(false);
    clickText();
    expect(onPlan).not.toHaveBeenCalled();
});
