import STTableRow from '#layout/STTableRow.vue';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import STContextMenu from './STContextMenu.vue';

function useFallback() {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'showPopover')!;
    Object.defineProperty(HTMLElement.prototype, 'showPopover', { value: undefined, configurable: true });
    onTestFinished(() => {
        Object.defineProperty(HTMLElement.prototype, 'showPopover', descriptor);
    });
}

function getPanel() {
    return document.querySelector<HTMLElement>('.st-context-menu')!;
}

test('opens, navigates, selects and dismisses without selecting again', async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const screen = render(() => h('div', [
        h('button', { onClick: (event: MouseEvent) => menu.value!.open(event) }, 'Meer'),
        h(STContextMenu, {
            ref: menu,
            label: 'Acties',
            actions: [
                { id: 'all', label: 'Alles', icon: 'check-box' },
                { id: 'none', label: 'Niets', icon: 'canceled' },
            ],
            onSelect,
            onClose,
        }),
    ]));
    const trigger = screen.getByRole('button', { name: 'Meer' });
    await trigger.click();
    const all = screen.getByRole('button', { name: 'Alles' });
    const none = screen.getByRole('button', { name: 'Niets' });
    await expect.element(all).toHaveFocus();
    await all.hover();
    await userEvent.keyboard('{ArrowUp}');
    await expect.element(none).toHaveFocus();
    expect(all.element().matches(':hover')).toBe(true);
    expect(all.element().matches(':focus-visible')).toBe(false);
    expect(none.element().matches(':focus-visible')).toBe(true);
    const focusStyle = getComputedStyle(none.element());
    expect(focusStyle.outlineStyle).toBe('solid');
    expect(focusStyle.outlineWidth).toBe('2px');
    expect(focusStyle.outlineOffset).toBe('-2px');
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(screen.getByRole('button', { name: 'Alles' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onClose).toHaveBeenCalledOnce();
    await trigger.click();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => onClose.mock.calls.length).toBe(2);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('none');
});

test.each([true, false])('places a context menu near the viewport edge with native support %s', async (native) => {
    if (!native) {
        useFallback();
    }
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const onClose = vi.fn();
    const onSelect = vi.fn();
    const screen = render(() => h('div', [
        h('button', {
            onContextmenu: (event: MouseEvent) => {
                event.preventDefault();
                menu.value!.open(event);
            },
        }, 'Rij'),
        h(STContextMenu, {
            ref: menu,
            label: 'Acties',
            actions: Array.from({ length: 10 }, (_, index) => ({ id: String(index), label: 'Bekijken ' + index, icon: 'eye' })),
            onClose,
            onSelect,
        }),
    ]));
    const panel = getPanel();
    expect(panel.getBoundingClientRect().width).toBe(0);
    panel.style.maxHeight = '100px';
    const trigger = screen.getByRole('button', { name: 'Rij' }).element() as HTMLButtonElement;
    trigger.focus();
    const event = new MouseEvent('contextmenu', { cancelable: true, clientX: 26, clientY: window.innerHeight - 2 });
    trigger.dispatchEvent(event);
    await nextTick();
    expect(event.defaultPrevented).toBe(true);
    const rect = panel.getBoundingClientRect();
    expect(rect.left).toBe(26);
    expect(rect.right).toBeLessThanOrEqual(window.innerWidth);
    expect(rect.bottom).toBe(event.clientY - 4);
    panel.scrollTop = 100;
    expect(panel.scrollTop).toBeGreaterThan(0);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(trigger);
    expect(panel.getBoundingClientRect().width).toBe(0);
    trigger.dispatchEvent(event);
    await nextTick();
    expect(panel.scrollTop).toBe(0);
    onClose.mockClear();
    await userEvent.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('0');
    expect(onSelect).toHaveBeenCalledBefore(onClose);
    expect(document.activeElement).toBe(trigger);

    trigger.dispatchEvent(event);
    await nextTick();
    expect(panel.hidden).toBe(false);
    panel.dispatchEvent(new Event('scroll'));
    expect(panel.hidden).toBe(false);
    trigger.parentElement!.dispatchEvent(new Event('scroll'));
    expect(panel.hidden).toBe(true);
    await expect.element(screen.getByRole('button', { name: 'Rij' })).toHaveFocus();
    trigger.dispatchEvent(event);
    await nextTick();
    window.dispatchEvent(new Event('blur'));
    expect(panel.hidden).toBe(true);

    const { innerWidth, innerHeight } = window;
    try {
        trigger.dispatchEvent(new MouseEvent('contextmenu', { clientX: innerWidth - 10, clientY: 20 }));
        await nextTick();
        expect(panel.hidden).toBe(false);
        expect(panel.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth - 8);
        await page.viewport(innerWidth - 100, innerHeight);
        await expect.poll(() => panel.hidden).toBe(true);
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test.each(['removed', 'replaced'])('keeps an empty menu hidden and dismisses it when actions are %s', async (change) => {
    const actions = ref<{ id: string; label: string; icon: string }[]>([]);
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const contextual = ref(false);
    const onSelect = vi.fn();
    const onClose = vi.fn(() => {
        contextual.value = false;
    });
    const screen = render(() => h('div', [
        h('button', {
            onClick: (event: MouseEvent) => {
                contextual.value = actions.value.length > 0;
                menu.value!.open(event);
            },
        }, 'Meer'),
        h(STContextMenu, {
            ref: menu,
            label: 'Acties',
            actions: actions.value,
            onClose,
            onSelect,
        }),
    ]));
    const trigger = screen.getByRole('button', { name: 'Meer' });
    const panel = getPanel();
    await trigger.click();
    expect(panel.hidden).toBe(true);
    expect(contextual.value).toBe(false);
    actions.value.push({ id: 'view', label: 'Bekijken', icon: 'eye' });
    await nextTick();
    await trigger.click();
    expect(panel.hidden).toBe(false);
    expect(contextual.value).toBe(true);
    actions.value = change === 'removed' ? [] : [{ id: 'export', label: 'Exporteren', icon: 'download' }];
    await nextTick();
    expect(panel.hidden).toBe(true);
    expect(contextual.value).toBe(false);
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSelect).not.toHaveBeenCalled();
    await expect.element(trigger).toHaveFocus();
});

test('keeps longer labels reachable when the menu grows near the bottom', async () => {
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const label = ref('Kort');
    const screen = render(() => h('div', [
        h('button', { onContextmenu: (event: MouseEvent) => menu.value!.open(event) }, 'Rij'),
        h(STContextMenu, {
            ref: menu,
            label: 'Acties',
            actions: [{ id: 'view', label: label.value, icon: 'eye' }],
        }),
    ]));
    screen.getByRole('button', { name: 'Rij' }).element().dispatchEvent(new MouseEvent('contextmenu', {
        clientX: 20,
        clientY: window.innerHeight - 2,
    }));
    await nextTick();
    label.value = 'Uitgebreide omschrijving '.repeat(20);
    await nextTick();
    const panel = getPanel();
    expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - 8);
    expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
    panel.scrollTop = panel.scrollHeight;
    expect(panel.scrollTop).toBeGreaterThan(0);
});

test.each([true, false])('dismisses outside the menu without selecting with native support %s', async (native) => {
    if (!native) {
        useFallback();
    }
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const onClose = vi.fn();
    const onSelect = vi.fn();
    const screen = render(() => h('div', [
        h('span', 'Buiten het menu'),
        h('button', 'Volgende rij'),
        h('button', { onClick: (event: MouseEvent) => menu.value!.open(event) }, 'Meer'),
        h(STContextMenu, {
            ref: menu,
            label: 'Acties',
            actions: [{ id: 'view', label: 'Bekijken', icon: 'eye' }],
            onClose,
            onSelect,
        }),
    ]));
    const panel = getPanel();
    const trigger = screen.getByRole('button', { name: 'Meer' });
    await trigger.click();
    await screen.getByText('Buiten het menu').click();
    expect(onClose).toHaveBeenCalledOnce();
    expect(panel.hidden).toBe(true);
    const next = screen.getByRole('button', { name: 'Volgende rij' });
    const action = page.getByRole('button', { name: 'Bekijken' });
    for (const blurFirst of [false, true]) {
        onClose.mockClear();
        await trigger.click();
        if (blurFirst) {
            (action.element() as HTMLButtonElement).blur();
        }
        (next.element() as HTMLButtonElement).focus();
        await expect.element(next).toHaveFocus();
        expect(onClose).toHaveBeenCalledOnce();
        expect(panel.hidden).toBe(true);
    }

    onClose.mockClear();
    await trigger.click();
    (action.element() as HTMLButtonElement).blur();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => panel.hidden).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSelect).not.toHaveBeenCalled();
});

test.each([true, false])('clears the retained row only when unmounting an open menu with native support %s', async (native) => {
    if (!native) {
        useFallback();
    }
    const mounted = ref(true);
    const contextual = ref(false);
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const onSelect = vi.fn();
    const onClose = vi.fn(() => {
        contextual.value = false;
    });
    const screen = render(() => h('div', [
        h(STTableRow, {
            label: 'Acties',
            selectionLabel: 'Selecteer Sofie',
            selected: false,
            contextual: contextual.value,
            onClick: (event: MouseEvent) => {
                contextual.value = true;
                menu.value!.open(event);
            },
        }, () => 'Sofie'),
        mounted.value && h(STContextMenu, {
            ref: menu,
            label: 'Rijacties',
            actions: [{ id: 'view', label: 'Bekijken', icon: 'eye' }],
            onClose,
            onSelect,
        }),
    ]));
    const row = screen.getByRole('article');
    await screen.getByRole('button', { name: 'Acties' }).click();
    await expect.element(row).toHaveClass('contextual');
    await expect.element(page.getByRole('button', { name: 'Bekijken' })).toBeVisible();
    mounted.value = false;
    await nextTick();
    expect(onClose).toHaveBeenCalledOnce();
    await expect.element(row).not.toHaveClass('contextual');
    mounted.value = true;
    await nextTick();
    mounted.value = false;
    await nextTick();
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSelect).not.toHaveBeenCalled();
});

test('keeps keyboard dismissal available after clicking a fallback menu separator', async () => {
    useFallback();
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const screen = render(() => h('div', [
        h('button', { onClick: (event: MouseEvent) => menu.value!.open(event) }, 'Meer'),
        h(STContextMenu, {
            ref: menu,
            label: 'Acties',
            actions: [
                { id: 'view', label: 'Bekijken', icon: 'eye' },
                { id: 'remove', label: 'Verwijderen', icon: 'trash', separator: true },
            ],
        }),
    ]));
    const panel = getPanel();
    const trigger = screen.getByRole('button', { name: 'Meer' });
    await trigger.click();
    await page.getByRole('separator').click();
    await expect.element(page.getByRole('button', { name: 'Bekijken' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(panel.hidden).toBe(true);
    await expect.element(trigger).toHaveFocus();
});

test('places a fallback menu outside an offset containing block', async () => {
    useFallback();
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const screen = render(() => h('div', {
        style: { position: 'fixed', bottom: '20px', right: '20px', width: '120px', height: '50px', contain: 'strict' },
    }, [
        h('button', { onClick: (event: MouseEvent) => menu.value!.open(event) }, 'Meer'),
        h(STContextMenu, {
            ref: menu,
            label: 'Acties',
            actions: [{ id: 'view', label: 'Bekijken', icon: 'eye' }],
        }),
    ]));
    const panel = getPanel();
    const trigger = screen.getByRole('button', { name: 'Meer' });
    await trigger.click();
    const rect = panel.getBoundingClientRect();
    expect(rect.right).toBeCloseTo(trigger.element().getBoundingClientRect().right);
    expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight - 8);
    expect(panel.contains(document.elementFromPoint(rect.left + 10, rect.top + 10))).toBe(true);
});

test.each([true, false])('opens with fresh row actions and respects focus moved by selection with native support %s', async (native) => {
    if (!native) {
        useFallback();
    }
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const destination = ref<HTMLButtonElement>();
    const row = ref('');
    const onClose = vi.fn(() => {
        row.value = '';
    });
    const screen = render(() => h('div', [
        h('button', { ref: destination }, 'Volgende'),
        ...['Lotte', 'Jan'].map(name => h('button', {
            onClick: (event: MouseEvent) => {
                row.value = name;
                menu.value!.open(event);
            },
        }, name)),
        h(STContextMenu, {
            ref: menu,
            label: 'Acties',
            actions: row.value ? [{ id: row.value, label: 'Bekijk ' + row.value, icon: 'eye' }] : [],
            onClose,
            onSelect: () => destination.value!.focus(),
        }),
    ]));

    await screen.getByRole('button', { name: 'Lotte' }).click();
    await expect.element(page.getByRole('button', { name: 'Bekijk Lotte' })).toHaveFocus();
    (screen.getByRole('button', { name: 'Jan' }).element() as HTMLButtonElement).click();
    await nextTick();
    expect(onClose).not.toHaveBeenCalled();
    expect(row.value).toBe('Jan');
    await expect.element(page.getByRole('button', { name: 'Bekijk Jan' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
    expect(row.value).toBe('');
    await expect.element(screen.getByRole('button', { name: 'Jan' })).toHaveFocus();

    for (const name of ['Lotte', 'Jan']) {
        onClose.mockClear();
        await screen.getByRole('button', { name }).click();
        const action = page.getByRole('button', { name: 'Bekijk ' + name });
        await expect.element(action).toHaveFocus();
        await userEvent.keyboard('{Enter}');
        expect(onClose).toHaveBeenCalledOnce();
        expect(getPanel().hidden).toBe(true);
        expect(document.activeElement).toBe(destination.value);
    }
});

test('opens at the pointer for an ordinary row click', async () => {
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const screen = render(() => h('div', [
        h('button', { onClick: (event: MouseEvent) => menu.value!.open(event, 'pointer') }, 'Rij'),
        h(STContextMenu, { ref: menu, label: 'Acties', actions: [{ id: 'view', label: 'Bekijk', icon: 'eye' }] }),
    ]));
    screen.getByRole('button', { name: 'Rij' }).element().dispatchEvent(new MouseEvent('click', { clientX: 92, clientY: 72, detail: 1 }));
    await nextTick();
    const rect = getPanel().getBoundingClientRect();
    expect(rect.left).toBe(92);
    expect(rect.top).toBe(76);
});

test.each([
    { platform: 'iOS' as const, covers: true },
    { platform: 'android' as const, covers: false },
])('opens at its button like $platform', async ({ platform, covers }) => {
    setTestDevice({ platform, phone: true });
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const screen = render(() => h('div', { style: 'padding: 20px' }, [
        h('button', { onClick: (event: MouseEvent) => menu.value!.open(event) }, 'Meer'),
        h(STContextMenu, {
            ref: menu,
            label: 'Acties',
            actions: [
                { id: 'edit', label: 'Bewerken', icon: 'edit' },
                { id: 'delete', label: 'Verwijderen', icon: 'trash', destructive: true, separator: true },
            ],
        }),
    ]));
    const button = screen.getByRole('button', { name: 'Meer' });
    await button.click();
    await Promise.all(getPanel().getAnimations({ subtree: true }).map(animation => animation.finished));

    const bounds = button.element().getBoundingClientRect();
    const panel = getPanel().getBoundingClientRect();
    expect(panel.top).toBeCloseTo(covers ? bounds.top : bounds.bottom, 0);
    expect(panel.left).toBeCloseTo(bounds.left, 0);
    expect(getPanel().querySelectorAll('.context-menu-group')).toHaveLength(2);
    expect(getPanel().querySelectorAll('hr')).toHaveLength(1);
});
