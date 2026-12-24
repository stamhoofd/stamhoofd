import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { setTestDevice } from '../../tests/environment.ts';
import STTabBar from './STTabBar.vue';

const items = [
    { id: 'leden', label: 'Leden', icon: 'group' },
    { id: 'verkoop', label: 'Verkoop', icon: 'basket', badge: '3' },
];

test('marks the selected item', () => {
    const screen = render(STTabBar, { props: { items, selected: 'verkoop' } });
    expect(screen.getByRole('button', { name: 'Leden' }).element().getAttribute('aria-current')).toBeNull();
    expect(screen.getByRole('button', { name: 'Verkoop' }).element().getAttribute('aria-current')).toBe('page');
});

test('emits select with the id, also for the selected item', async () => {
    const onSelect = vi.fn();
    const screen = render(STTabBar, { props: { items, selected: 'leden', onSelect } });
    await screen.getByRole('button', { name: 'Verkoop' }).click();
    await screen.getByRole('button', { name: 'Leden' }).click();
    expect(onSelect.mock.calls.map(call => call[0])).toEqual(['verkoop', 'leden']);
});

test('shows the badge of an item', () => {
    const screen = render(STTabBar, { props: { items } });
    expect(screen.container.querySelectorAll('.st-tab-bar-item-badge').length).toBe(1);
    expect(screen.getByRole('button', { name: 'Verkoop' }).element().textContent).toContain('3');
});

test.each([
    ['iOS', 'ios'],
    ['android', 'android'],
] as const)('uses the %s design on that platform', (platform, className) => {
    setTestDevice({ platform, phone: true });
    const screen = render(STTabBar, { props: { items } });
    expect(screen.container.querySelector('.st-tab-bar.' + className)).not.toBeNull();
});

test('uses the default design on the web', () => {
    const screen = render(STTabBar, { props: { items } });
    expect(screen.container.querySelector('.st-tab-bar.ios, .st-tab-bar.android')).toBeNull();
});
