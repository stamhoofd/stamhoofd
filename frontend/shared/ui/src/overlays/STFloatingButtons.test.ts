import '@stamhoofd/scss/base/reset.scss';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STFloatingButton from './STFloatingButton.vue';
import STFloatingButtons from './STFloatingButtons.vue';

test('every button has its own action, and a disabled one has none', async () => {
    const zoomIn = vi.fn();
    const zoomOut = vi.fn();
    const screen = render(STFloatingButtons, {
        props: { label: 'Zoomen' },
        slots: {
            default: () => [
                h(STFloatingButton, { icon: 'zoom-in', label: 'Inzoomen', disabled: true, onClick: zoomIn }),
                h(STFloatingButton, { icon: 'zoom-out', label: 'Uitzoomen', onClick: zoomOut }),
            ],
        },
    });
    const group = screen.getByRole('group', { name: 'Zoomen' });

    await group.getByRole('button', { name: 'Uitzoomen' }).click();
    (group.getByRole('button', { name: 'Inzoomen' }).element() as HTMLButtonElement).click();

    expect(zoomOut).toHaveBeenCalledOnce();
    expect(zoomIn).not.toHaveBeenCalled();
});
