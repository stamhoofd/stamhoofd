import STContextMenu from '#overlays/STContextMenu.vue';
import { expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STSecondaryText from '#typography/STSecondaryText.vue';
import STTableRowFooter from './STTableRowFooter.vue';
import STTableRowTitle from './STTableRowTitle.vue';
import STTableRow from './STTableRow.vue';

test('keeps selection, range, context and row activation separate', async () => {
    const change = vi.fn();
    const onRange = vi.fn();
    const onClick = vi.fn();
    const onContextmenu = vi.fn();
    const screen = render(STTableRow, {
        props: {
            'label': 'Acties',
            'tooltip': 'Lotte #1047',
            'selectionLabel': 'Selecteer rij',
            'selected': false,
            'onUpdate:selected': change,
            onRange,
            onClick,
            onContextmenu,
        },
        slots: { default: 'Lotte' },
    });
    const checkbox = screen.getByRole('checkbox', { name: 'Selecteer rij' });
    const target = screen.container.querySelector('label[for]')!;
    expect(target.getBoundingClientRect()).toMatchObject({ width: 24, height: 24 });
    await screen.getByRole('article').click({ position: { x: 7, y: 23 } });
    checkbox.element().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
    expect(onRange).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledExactlyOnceWith(true);
    expect(onClick).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: 'Acties' });
    await expect.element(button).toHaveAttribute('title', 'Lotte #1047');
    button.element().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(onContextmenu).toHaveBeenCalledOnce();
    expect(onClick).not.toHaveBeenCalled();
    await button.click();
    expect(onClick).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledExactlyOnceWith(true);
});

test.each(['left', 'default'])('a click on something above the button in #%s is a click on the row', async (slot) => {
    const onClick = vi.fn();
    const screen = render(STTableRow, {
        props: { label: 'Open Lotte', onClick },
        slots: { default: 'Lotte', [slot]: () => h('span', { role: 'img', style: 'position: relative; z-index: 1' }, 'icoon') },
    });
    await screen.getByRole('img').click({ modifiers: ['Shift'] });
    expect(onClick).toHaveBeenCalledOnce();
    expect(onClick.mock.lastCall![0]).toMatchObject({ shiftKey: true });
    await screen.getByRole('button', { name: 'Open Lotte' }).click({ position: { x: 200, y: 5 } });
    expect(onClick).toHaveBeenCalledTimes(2);
});

test.each([320, 510, 1024])('leaves room between the checkbox and the title at %i px', async (width) => {
    const { innerWidth, innerHeight } = window;
    try {
        await page.viewport(width, 800);
        const screen = render(STTableRow, {
            props: { label: 'Open Lotte', selectionLabel: 'Selecteer Lotte', selected: true },
            slots: { default: () => h(STTableRowTitle, { title: 'Lotte', suffix: '#1047', value: '€ 42' }) },
        });
        const checkbox = screen.getByRole('checkbox').element().getBoundingClientRect();
        const title = screen.container.querySelector('.st-table-row-title')!.getBoundingClientRect();
        const action = screen.getByRole('button').element().getBoundingClientRect();
        expect(title.left - checkbox.right).toBe(16);
        expect(action.left).toBe(title.left);
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test('keeps label clicks local to separate Vue apps on a shared docs page', async () => {
    const models = ref([false, false]);
    for (const [index, name] of ['Jan', 'Sofie'].entries()) {
        await render(() => h(STTableRow, {
            'label': name,
            'selectionLabel': 'Selecteer ' + name,
            'selected': models.value[index]!,
            'onUpdate:selected': (selected: boolean) => {
                models.value[index] = selected;
            },
        }, () => name));
    }
    const checkbox = page.getByRole('checkbox', { name: 'Selecteer Sofie' });
    await page.getByRole('article').nth(1).click({ position: { x: 7, y: 23 } });
    expect(models.value).toEqual([false, true]);
    await expect.element(checkbox).toBeChecked();
    await checkbox.click();
    expect(models.value).toEqual([false, false]);
    await expect.element(checkbox).not.toBeChecked();
});

test.each(['ctrlKey', 'metaKey'])('toggles once with %s and keeps the row inactive', async (modifier) => {
    const selected = ref(false);
    const update = vi.fn((value: boolean) => {
        selected.value = value;
    });
    const onRange = vi.fn();
    const onClick = vi.fn();
    const screen = render(() => h(STTableRow, {
        'label': 'Acties',
        'selectionLabel': 'Selecteer rij',
        'selected': selected.value,
        'onUpdate:selected': update,
        onRange,
        onClick,
    }, () => 'Lotte'));
    const checkbox = screen.getByRole('checkbox');
    // Vue skips a listener when the event's Date.now() is not later than the moment the
    // listener was attached, so a click in the same millisecond as the render misses the row.
    const renderedAt = Date.now();
    await expect.poll(() => Date.now()).toBeGreaterThan(renderedAt);
    // A native Control-click opens the context menu on macOS.
    checkbox.element().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, [modifier]: true }));
    expect(update).toHaveBeenCalledExactlyOnceWith(true);
    expect(selected.value).toBe(true);
    // STCheckbox restores a cancelled native activation on the next frame.
    await new Promise(resolve => requestAnimationFrame(resolve));
    await expect.element(checkbox).toBeChecked();
    expect(onClick).not.toHaveBeenCalled();
    expect(onRange).not.toHaveBeenCalled();
});

test.each(['button', 'padding', 'label'])('keeps selection and restores focus after right-clicking another row’s %s', async (area) => {
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const names = ['Lotte', 'Jan', 'Sofie'];
    const selected = ref(new Set(names.slice(0, 2)));
    const context = ref('');
    const screen = render(() => h('div', [
        ...names.map(name => h(STTableRow, {
            'label': name,
            'selectionLabel': 'Selecteer ' + name,
            'selected': selected.value.has(name),
            'onUpdate:selected': (value: boolean) => {
                if (value) {
                    selected.value.add(name);
                } else {
                    selected.value.delete(name);
                }
            },
            'contextual': context.value === name,
            'onContextmenu': (event: MouseEvent) => {
                event.preventDefault();
                context.value = name;
                menu.value!.open(event);
            },
        }, () => name)),
        h(STContextMenu, {
            ref: menu,
            label: 'Acties',
            actions: [{ id: 'view', label: 'Bekijken', icon: 'eye' }],
            onClose: () => {
                context.value = '';
            },
        }),
    ]));

    const action = screen.getByRole('button', { name: 'Sofie' });
    const row = screen.getByRole('article').nth(2);
    if (area === 'button') {
        await action.click({ button: 'right' });
    } else {
        await row.click({ button: 'right', position: { x: area === 'label' ? 7 : 2, y: 23 } });
    }
    await expect.element(screen.getByRole('button', { name: 'Bekijken' })).toBeVisible();
    expect(context.value).toBe('Sofie');
    expect([...screen.container.querySelectorAll('article.contextual')]).toEqual([row.element()]);
    expect([...selected.value]).toEqual(['Lotte', 'Jan']);
    await userEvent.keyboard('{Escape}');
    await expect.element(screen.getByRole('button', { name: 'Bekijken' })).not.toBeInTheDocument();
    expect(context.value).toBe('');
    expect(screen.container.querySelector('article.contextual')).toBeNull();
    await expect.element(area === 'label' ? screen.getByRole('checkbox', { name: 'Selecteer Sofie' }) : action).toHaveFocus();
    expect([...selected.value]).toEqual(['Lotte', 'Jan']);
});

test('stacks title, text and footer without adding controls to a static row', () => {
    const { container } = render(STTableRow, {
        slots: {
            default: () => [
                h(STTableRowTitle, { title: 'Lotte', suffix: '#1047', value: '€ 42' }),
                h(STSecondaryText, { label: 'Spaghetti' }),
                h(STSecondaryText, { label: 'Zonder kaas' }),
                h(STTableRowFooter, null, () => 'Afhalen'),
            ],
        },
    });
    expect(container.querySelector('input, button')).toBeNull();
    const title = container.querySelector('.st-table-row-title')!.getBoundingClientRect();
    const [first, second] = [...container.querySelectorAll('.st-secondary-text')].map(element => element.getBoundingClientRect());
    const footer = container.querySelector('.st-table-row-footer')!.getBoundingClientRect();
    expect(first!.top - title.bottom).toBeCloseTo(0);
    expect(second!.top - first!.bottom).toBeCloseTo(0);
    expect(footer.top - second!.bottom).toBeCloseTo(5);
});

test('allows an action without a checkbox', async () => {
    const onClick = vi.fn();
    const screen = render(STTableRow, { props: { label: 'Open Lotte', onClick }, slots: { default: 'Lotte' } });
    expect(screen.container.querySelector('input')).toBeNull();
    await screen.getByRole('button', { name: 'Open Lotte' }).click();
    expect(onClick).toHaveBeenCalledOnce();
});

test('allows selection without a row action', async () => {
    const change = vi.fn();
    const screen = render(STTableRow, {
        props: { 'selectionLabel': 'Selecteer Lotte', 'onUpdate:selected': change, 'selected': false },
        slots: { default: 'Lotte' },
    });
    expect(screen.container.querySelector('button')).toBeNull();
    await screen.getByRole('checkbox', { name: 'Selecteer Lotte' }).click();
    expect(change).toHaveBeenCalledExactlyOnceWith(true);
});

test('highlights a static row while its context menu is open without moving the content', async () => {
    const { container, rerender } = render(STTableRow, { props: { contextual: false }, slots: { default: 'Lotte' } });
    const row = container.querySelector('article')!;
    const original = getComputedStyle(row).backgroundColor;
    const rect = row.getBoundingClientRect();
    await rerender({ contextual: true });
    expect(getComputedStyle(row).backgroundColor).not.toBe(original);
    expect(getComputedStyle(row).boxShadow).not.toBe('none');
    expect(row.getBoundingClientRect().height).toBe(rect.height);
    await rerender({ contextual: false });
    expect(getComputedStyle(row).backgroundColor).toBe(original);
    expect(getComputedStyle(row).boxShadow).toBe('none');
});

test.each(['selected', 'contextual'] as const)('keeps the %s background on hover', async (state) => {
    const screen = render(STTableRow, {
        props: { label: 'Open Lotte', [state]: true },
        slots: { default: 'Lotte' },
    });
    const row = screen.getByRole('article');
    const before = getComputedStyle(row.element()).backgroundColor;
    await row.hover();
    expect(getComputedStyle(row.element()).backgroundColor).toBe(before);
});

test.each([undefined, 'Selecteer Lotte'])('decorative content sits between the checkbox and the text (%s)', (selectionLabel) => {
    const { container } = render(STTableRow, {
        props: { label: 'Lotte', selectionLabel },
        slots: { left: () => h('span', { class: 'photo', style: 'display: block; width: 36px; height: 36px' }), default: () => h('p', { class: 'text' }, 'Lotte') },
    });
    const box = (selector: string) => container.querySelector(selector)!.getBoundingClientRect();

    expect(box('.text').left - box('.photo').right).toBe(12);
    if (selectionLabel) {
        expect(box('input').right).toBeLessThan(box('.photo').left);
    }
});

test('the line between two rows starts at the text, also after a thumbnail', () => {
    const { container } = render(() => ['Lotte', 'Jan'].map(name => h(STTableRow, { label: name, selectionLabel: 'Selecteer ' + name }, {
        left: () => h('span', { style: 'display: block; width: 36px; height: 36px' }),
        default: () => h('p', { class: 'text' }, name),
    })));
    const row = container.querySelectorAll('article')[1]!;
    const line = getComputedStyle(row, '::before');
    expect(parseFloat(line.width)).toBeCloseTo(row.querySelector('.text')!.getBoundingClientRect().width);
});
