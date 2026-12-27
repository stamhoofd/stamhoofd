import { describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { nextTick } from 'vue';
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

test('keeps a badge with two digits on one line', () => {
    const screen = render(STTabBar, { props: { items: [{ id: 'verkoop', label: 'Verkoop', icon: 'basket', badge: '12' }] } });
    // The apps set this on the body
    (screen.container as HTMLElement).style.wordBreak = 'break-word';
    // The height is fixed, so a second line only shows up in the scroll height
    expect(screen.container.querySelector('.st-tab-bar-item-badge')!.scrollHeight).toBe(16);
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

describe('the lens of the iOS tab bar', () => {
    const tabs = [
        { id: 'leden', label: 'Leden', icon: 'group' },
        { id: 'verkoop', label: 'Verkoop', icon: 'basket' },
        { id: 'meer', label: 'Meer', icon: 'more' },
    ];

    function renderTabBar() {
        setTestDevice({ platform: 'iOS', phone: true });
        const onSelect = vi.fn();
        const screen = render(STTabBar, { props: { items: tabs, selected: 'leden', onSelect } });
        const lens = () => screen.container.querySelector<HTMLElement>('.st-tab-bar-lens');
        const container = screen.container.querySelector<HTMLElement>('.st-tab-bar-container')!;

        return {
            screen,
            selectedIds: () => onSelect.mock.calls.map(call => call[0] as string),
            lensPosition: () => Number(lens()!.style.getPropertyValue('--lens-position')),
            isLifted: () => container.classList.contains('lifted'),
            lens,
            select: (id: string | null) => screen.rerender({ selected: id ?? undefined }),
            /** Sends a pointer event at the center of a tab, or `x` and `y` pixels from it. */
            send: async (type: string, index: number, { pointerType = 'touch', pointerId = 1, x = 0, y = 0 } = {}) => {
                const button = screen.container.querySelectorAll('button')[index];
                const rect = button.getBoundingClientRect();
                button.dispatchEvent(new PointerEvent(type, {
                    bubbles: true,
                    isPrimary: true,
                    pointerId,
                    pointerType,
                    clientX: rect.left + rect.width / 2 + x,
                    clientY: rect.top + rect.height / 2 + y,
                }));
                await nextTick();
            },
        };
    }

    test('follows the finger and selects the tab where a drag ends', async () => {
        const { send, selectedIds, lensPosition } = renderTabBar();
        await send('pointerdown', 0);
        await send('pointermove', 1);
        await expect.poll(lensPosition).toBeCloseTo(1, 1);
        await send('pointermove', 2);
        await expect.poll(lensPosition).toBeCloseTo(2, 1);
        expect(selectedIds()).toEqual([]);

        await send('pointerup', 2);
        expect(selectedIds()).toEqual(['meer']);
    });

    test('moves without a transition while it follows the finger', async () => {
        const { send, lens, lensPosition } = renderTabBar();
        await send('pointerdown', 0);
        await send('pointermove', 1);
        expect(lensPosition()).toBeLessThan(0.5);
        await expect.poll(lensPosition).toBeGreaterThan(0.5);

        // A transition that starts again for every move of the finger stutters in Safari
        const moving = [lens()!, lens()!.querySelector('.st-tab-bar-lens-items')!];
        expect(moving.flatMap(element => element.getAnimations())).toEqual([]);
        await send('pointerup', 1);
    });

    test('does not jump to a finger that touches the side of a tab', async () => {
        const { screen, send, lensPosition, selectedIds } = renderTabBar();
        const { width } = screen.container.querySelector('button')!.getBoundingClientRect();
        await send('pointerdown', 0, { x: width * 0.4 });
        await send('pointermove', 0, { x: width * 0.4 + 8 });
        await new Promise(resolve => setTimeout(resolve, 200));
        expect(lensPosition()).toBeGreaterThan(0);
        expect(lensPosition()).toBeLessThan(0.2);

        // Below the finger once it has moved half a tab
        await send('pointermove', 1, { x: width * 0.3 });
        await expect.poll(lensPosition).toBeCloseTo(1.3, 1);
        await send('pointerup', 1, { x: width * 0.3 });
        expect(selectedIds()).toEqual(['verkoop']);
    });

    test.each([
        { index: 0, touch: 0.25, end: 0, name: 'first' },
        { index: 2, touch: -0.25, end: 2, name: 'last' },
    ])('stays inside the bar when a finger drags outwards on the $name tab', async ({ index, touch, end }) => {
        const { screen, send, lens, lensPosition } = renderTabBar();
        const { width } = screen.container.querySelector('button')!.getBoundingClientRect();
        await send('pointerdown', index, { x: width * touch });
        const element = lens();
        await send('pointermove', index, { x: width * -touch });
        // The lens of the first tab is already there: give it time to move past the tab
        await new Promise(resolve => setTimeout(resolve, 100));
        await expect.poll(lensPosition).toBeCloseTo(end, 2);
        expect(lens()).toBe(element);
        await send('pointerup', index, { x: width * -touch });
    });

    test('keeps the lens when a drag starts while it moves past the first tab', async () => {
        const { screen, send, select, lens, lensPosition } = renderTabBar();
        await select('meer');
        const element = lens()!;
        await Promise.all(element.getAnimations().map(animation => animation.finished));
        await send('pointerdown', 0);
        // The moment at which the spring is the furthest past the tab
        for (const animation of element.getAnimations()) {
            animation.pause();
            animation.currentTime = 280;
        }
        expect(element.getBoundingClientRect().left).toBeLessThan(screen.container.querySelector('button')!.getBoundingClientRect().left);
        await send('pointermove', 0, { x: 8 });
        expect(lensPosition()).toBeGreaterThanOrEqual(0);
        expect(lens()).toBe(element);
        await send('pointerup', 0, { x: 8 });
    });

    test('selects the tab below the finger when the lens is not there yet', async () => {
        const { screen, send, selectedIds } = renderTabBar();
        const { width } = screen.container.querySelector('button')!.getBoundingClientRect();
        await send('pointerdown', 0, { x: width * 0.4 });
        await send('pointermove', 1, { x: width * -0.4 });
        await send('pointerup', 1, { x: width * -0.4 });
        expect(selectedIds()).toEqual(['verkoop']);
    });

    test('moves with a curve that Safari does not run on the main thread', () => {
        const { lens } = renderTabBar();
        const elements = [lens()!, ...lens()!.querySelectorAll('.st-tab-bar-lens-items, .st-tab-bar-lens-glass, .st-tab-bar-lens-window')];
        expect(elements).toHaveLength(4);
        for (const element of elements) {
            expect(getComputedStyle(element).transitionTimingFunction).not.toContain('linear(');
        }
    });

    test('selects nothing when a drag ends on the selected tab', async () => {
        const { send, selectedIds } = renderTabBar();
        await send('pointerdown', 0);
        await send('pointermove', 2);
        await send('pointermove', 0);
        await send('pointerup', 0);
        expect(selectedIds()).toEqual([]);
    });

    test('ignores the click of the browser after a drag with the mouse', async () => {
        const { screen, send, selectedIds } = renderTabBar();
        await send('pointerdown', 1, { pointerType: 'mouse' });
        await send('pointermove', 2, { pointerType: 'mouse' });
        await send('pointerup', 2, { pointerType: 'mouse' });
        screen.container.querySelectorAll('button')[1].click();
        expect(selectedIds()).toEqual(['meer']);
    });

    test.each(['touch', 'pen'])('selects a tab tapped with a %s once, also the selected tab', async (pointerType) => {
        const { screen, send, selectedIds } = renderTabBar();
        await send('pointerdown', 1, { pointerType });
        await send('pointerup', 1, { pointerType });
        await send('pointerdown', 0, { pointerType });
        await send('pointerup', 0, { pointerType });
        expect(selectedIds()).toEqual(['verkoop', 'leden']);

        // A touch does not also send a click
        const touchstart = new Event('touchstart', { bubbles: true, cancelable: true });
        screen.container.querySelector('button')!.dispatchEvent(touchstart);
        expect(touchstart.defaultPrevented).toBe(true);
    });

    test('still taps the selected tab when the finger moves a little', async () => {
        const { send, selectedIds } = renderTabBar();
        await send('pointerdown', 0);
        await send('pointermove', 0, { x: 10 });
        await send('pointerup', 0, { x: 10 });
        expect(selectedIds()).toEqual(['leden']);
    });

    test('selects nothing when the finger lifts far above the bar', async () => {
        const { send, selectedIds, lensPosition } = renderTabBar();
        await send('pointerdown', 1);
        await send('pointermove', 2, { y: -300 });
        await send('pointerup', 2, { y: -300 });
        expect(selectedIds()).toEqual([]);
        expect(lensPosition()).toBe(0);
    });

    test('takes the focus away from an input, so it can save its value', async () => {
        const { send } = renderTabBar();
        const input = document.createElement('input');
        document.body.append(input);
        input.focus();
        await send('pointerdown', 1);
        await send('pointerup', 1);
        expect(document.activeElement).not.toBe(input);
        input.remove();
    });

    test('lifts while it moves to a tab that the app selects', async () => {
        const { select, lensPosition, isLifted } = renderTabBar();
        expect(isLifted()).toBe(false);
        await select('verkoop');
        expect(lensPosition()).toBe(1);
        expect(isLifted()).toBe(true);
        await expect.poll(isLifted).toBe(false);
    });

    test('appears on the selected tab without moving to it', async () => {
        const { select, lens, lensPosition, isLifted } = renderTabBar();
        await select(null);
        expect(lens()).toBeNull();
        expect(isLifted()).toBe(false);

        await select('meer');
        expect(lensPosition()).toBe(2);
        expect(isLifted()).toBe(false);
        expect(lens()!.getAnimations({ subtree: true })).toEqual([]);
    });

    test('stays on the selected tab without moving when a tab is added before it', async () => {
        const { screen, select, lens, lensPosition, isLifted } = renderTabBar();
        await select('verkoop');
        await expect.poll(isLifted).toBe(false);
        await screen.rerender({ items: [{ id: 'start', label: 'Start', icon: 'home' }, ...tabs] });
        expect(lensPosition()).toBe(2);
        expect(isLifted()).toBe(false);
        expect(lens()!.getAnimations({ subtree: true })).toEqual([]);
    });

    test('still works when the end of an earlier touch got lost', async () => {
        const { send, selectedIds } = renderTabBar();
        await send('pointerdown', 1, { pointerId: 1 });
        await send('pointerdown', 2, { pointerId: 2 });
        await send('pointerup', 2, { pointerId: 2 });
        expect(selectedIds()).toEqual(['meer']);
    });

    test('moves back when the tapped tab does not become the selected tab', async () => {
        const { send, lensPosition } = renderTabBar();
        await send('pointerdown', 2);
        await send('pointerup', 2);
        expect(lensPosition()).toBe(2);
        await expect.poll(lensPosition).toBe(0);
    });

    test('moves back when the browser cancels the touch', async () => {
        const { send, selectedIds, lensPosition } = renderTabBar();
        await send('pointerdown', 1);
        await send('pointercancel', 1);
        expect(lensPosition()).toBe(0);
        expect(selectedIds()).toEqual([]);
    });
});

test.each(['web', 'android'] as const)('has no lens on %s', async (platform) => {
    setTestDevice({ platform, phone: true });
    const onSelect = vi.fn();
    const screen = render(STTabBar, { props: { items, selected: 'leden', onSelect } });
    expect(screen.container.querySelector('.st-tab-bar-lens')).toBeNull();
    await screen.getByRole('button', { name: 'Verkoop' }).click();
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.container.querySelector('.lifted')).toBeNull();
});

describe('the ripple of the Android tab bar', () => {
    function renderTabBar(platform: 'web' | 'iOS' | 'android') {
        setTestDevice({ platform, phone: true });
        const screen = render(STTabBar, { props: { items, selected: 'leden' } });
        const buttons = screen.container.querySelectorAll('button');
        return {
            screen,
            send: async (type: string, index = 1, isPrimary = true) => {
                buttons[index].dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary, pointerType: 'touch' }));
                await nextTick();
            },
            hasRipple: (index = 1) => buttons[index].classList.contains('ripple'),
        };
    }

    test('stays visible for a moment after a short tap', async () => {
        const { send, hasRipple } = renderTabBar('android');
        await send('pointerdown');
        expect(hasRipple()).toBe(true);
        await send('pointerup');
        expect(hasRipple()).toBe(true);
        await expect.poll(() => hasRipple()).toBe(false);
    });

    test('stays visible while a finger holds the tab', async () => {
        const { send, hasRipple } = renderTabBar('android');
        await send('pointerdown');
        await new Promise(resolve => setTimeout(resolve, 300));
        expect(hasRipple()).toBe(true);
        await send('pointerup');
        await expect.poll(() => hasRipple()).toBe(false);
    });

    test('stays on the first tab when a second finger touches another tab', async () => {
        const { send, hasRipple } = renderTabBar('android');
        await send('pointerdown', 1);
        await send('pointerdown', 0, false);
        expect(hasRipple(1)).toBe(true);
        expect(hasRipple(0)).toBe(false);
    });

    test('finishes on a tab when another tab is tapped right after it', async () => {
        const { send, hasRipple } = renderTabBar('android');
        await send('pointerdown', 1);
        await send('pointerup', 1);
        await send('pointerdown', 0);
        expect(hasRipple(1)).toBe(true);
        expect(hasRipple(0)).toBe(true);

        // The end of the first ripple does not end the one of the tab that is still pressed
        await expect.poll(() => hasRipple(1)).toBe(false);
        expect(hasRipple(0)).toBe(true);
    });

    test('ends when the browser cancels the touch', async () => {
        const { send, hasRipple } = renderTabBar('android');
        await send('pointerdown');
        await send('pointercancel');
        await expect.poll(() => hasRipple()).toBe(false);
    });

    test.each(['web', 'iOS'] as const)('does not exist on %s, and neither does the second icon', async (platform) => {
        const { screen, send, hasRipple } = renderTabBar(platform);
        await send('pointerdown');
        expect(hasRipple()).toBe(false);
        expect(screen.container.querySelector('.st-tab-bar-item-icon-selected')).toBeNull();
    });
});
