import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STIconButton from './STIconButton.vue';

test.each([true, false])('exposes an accessible action when disabled is %s', (disabled) => {
    const onClick = vi.fn();
    const screen = render(STIconButton, { props: { icon: 'more', label: 'Meer acties', disabled, onClick } });
    const button = screen.getByRole('button', { name: 'Meer acties' }).element() as HTMLButtonElement;
    button.click();
    expect(onClick).toHaveBeenCalledTimes(disabled ? 0 : 1);
});
