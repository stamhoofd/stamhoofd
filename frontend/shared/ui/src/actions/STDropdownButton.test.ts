import '@stamhoofd/scss/base/reset.scss';
import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STDropdownButton from './STDropdownButton.vue';

test('shows the chosen option and emits the click', async () => {
    const onClick = vi.fn();
    const screen = render(STDropdownButton, { props: { icon: 'calendar', text: '7 dagen', label: 'Periode: 7 dagen', onClick } });
    const button = screen.getByRole('button', { name: 'Periode: 7 dagen' });
    await expect.element(button).toHaveTextContent('7 dagen');
    await expect.element(button).toHaveAttribute('aria-haspopup', 'listbox');
    await button.click();
    expect(onClick).toHaveBeenCalledExactlyOnceWith(expect.any(MouseEvent));
});

test('only shows the icon and the arrow without a text', async () => {
    const screen = render(STDropdownButton, { props: { icon: 'sync', label: 'Vergelijken met' } });
    const button = screen.getByRole('button', { name: 'Vergelijken met' });
    await expect.element(button).toHaveTextContent('');
    expect(button.element().querySelectorAll('.icon')).toHaveLength(2);
});

test('keeps its width and keeps working while loading', async () => {
    const onClick = vi.fn();
    const screen = render(STDropdownButton, { props: { text: 'vs Toneel', label: 'Vergelijken met: vs Toneel', loading: false, onClick } });
    const button = screen.getByRole('button');
    const width = button.element().getBoundingClientRect().width;

    await screen.rerender({ loading: true });
    expect(button.element().querySelector('.arrow-down-small')).toBeNull();
    expect(button.element().getBoundingClientRect().width).toBeCloseTo(width, 0);
    await button.click();
    expect(onClick).toHaveBeenCalledOnce();
});
