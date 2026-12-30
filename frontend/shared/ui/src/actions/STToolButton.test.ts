import '@stamhoofd/scss/base/reset.scss';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STToolButton from './STToolButton.vue';

test('only emits click while it is enabled', async () => {
    const onClick = vi.fn();
    const screen = render(STToolButton, { props: { label: 'Buigen', icon: 'curve-around', disabled: false, onClick } });
    const button = screen.getByRole('button', { name: 'Buigen' });

    await button.click();
    expect(onClick).toHaveBeenCalledOnce();

    await screen.rerender({ disabled: true });
    (button.element() as HTMLButtonElement).click();
    expect(onClick).toHaveBeenCalledOnce();
});
