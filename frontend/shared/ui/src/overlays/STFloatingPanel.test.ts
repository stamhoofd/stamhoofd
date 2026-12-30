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
            actions: () => h(STButton, { variant: 'text', size: 'small', onClick: onButton }, () => 'Annuleren'),
        }),
    ]));
    // What is at the text of the panel, for a real click
    const clickText = () => {
        const { x, y, width, height } = screen.getByText('Klik op elke hoek').element().getBoundingClientRect();
        (document.elementFromPoint(x + width / 2, y + height / 2) as HTMLElement).click();
    };
    return { screen, onPlan, onButton, clickText };
}

test('a click on the text reaches the plan below a click-through panel', async () => {
    const { screen, onPlan, onButton, clickText } = renderAbovePlan(true);
    clickText();
    expect(onPlan).toHaveBeenCalledOnce();

    await screen.getByRole('button', { name: 'Annuleren' }).click();
    expect(onButton).toHaveBeenCalledOnce();
    expect(onPlan).toHaveBeenCalledOnce();
});

test('a panel keeps clicks by default', () => {
    const { onPlan, clickText } = renderAbovePlan(false);
    clickText();
    expect(onPlan).not.toHaveBeenCalled();
});
