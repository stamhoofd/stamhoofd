import '@stamhoofd/scss/base/reset.scss';
import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STButton from '../actions/STButton.vue';
import STSidebarItem from './STSidebarItem.vue';

test('the item and its actions are separate buttons', async () => {
    const onClick = vi.fn();
    const onDelete = vi.fn();
    const screen = render(STSidebarItem, {
        props: { label: 'Balkon', count: 64, onClick },
        slots: { actions: () => h(STButton, { variant: 'icon', size: 'small', icon: 'trash', label: 'Verwijderen', onClick: onDelete }) },
    });

    await screen.getByRole('button', { name: 'Balkon 64' }).click();
    expect(onClick).toHaveBeenCalledOnce();

    await screen.getByRole('button', { name: 'Verwijderen' }).click();
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClick).toHaveBeenCalledOnce();
});

test('tells screen readers which item is selected', async () => {
    const screen = render(STSidebarItem, { props: { label: 'Balkon', selected: true } });
    const button = screen.getByRole('button', { name: 'Balkon' });
    await expect.element(button).toHaveAttribute('aria-current', 'true');

    await screen.rerender({ selected: false });
    await expect.element(button).not.toHaveAttribute('aria-current');
});

test('shows a count of zero', async () => {
    const screen = render(STSidebarItem, { props: { label: 'Balkon', count: 0 } });
    await expect.element(screen.getByText('0', { exact: true })).toBeVisible();
});

test.each(['seat', 'label'])('the text starts right after the icon %s', (icon) => {
    const screen = render(STSidebarItem, { props: { label: 'Tekst', icon }, attrs: { style: 'width: 210px' } });
    const { left } = screen.getByRole('button').element().getBoundingClientRect();
    // 8 px padding, the icon of 16 px and 9 px in between
    expect(screen.getByText('Tekst').element().getBoundingClientRect().left - left).toBeCloseTo(33, 0);
});
