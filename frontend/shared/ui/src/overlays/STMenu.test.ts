import '@stamhoofd/scss/base/reset.scss';
import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { describe, expect, test, vi } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, KeepAlive, nextTick, ref } from 'vue';
import STBottomSheet from './STBottomSheet.vue';
import STMenu from './STMenu.vue';
import STMenuField from './STMenuField.vue';
import STMenuItem from './STMenuItem.vue';
import STMenuSearch from './STMenuSearch.vue';
import STMenuSection from './STMenuSection.vue';

/**
 * Renders the menu and returns which element the menu focused while mounting. The test renderer moves the focus away
 * after mounting, so the test focuses that element again, like it stays focused in the apps.
 */
async function renderFocused(component: Parameters<typeof render>[0], options?: Parameters<typeof render>[1]) {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    const screen = render(component, options);
    const focused = focus.mock.contexts.at(-1) as HTMLElement | undefined;
    focus.mockRestore();
    focused?.focus();
    await settle();
    return { screen, focused };
}

const groups = ['Kapoenen', 'Welpen', 'Jonggivers', 'Givers'];

/** Waits until the menu has selected its first item. */
async function settle() {
    await nextTick();
    await nextTick();
}

/** Presses a key in the focused element. Returns false when the menu handled it (prevented the default). */
async function press(key: string) {
    const handled = !document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await settle();
    return handled;
}

function selectedLabel(container: HTMLElement) {
    return container.querySelector('[role=option][aria-selected=true] .label')?.textContent ?? null;
}

async function renderSearchMenu(options: { disabled?: string } = {}) {
    const clicks: string[] = [];
    const query = ref('');
    const { screen, focused } = await renderFocused(defineComponent({
        setup: () => () => h(STMenu, null, {
            prefix: () => h(STMenuSearch, { 'modelValue': query.value, 'onUpdate:modelValue': (value: string) => { query.value = value; } }),
            default: () => groups
                .filter(name => name.toLowerCase().includes(query.value.toLowerCase()))
                .map(name => h(STMenuItem, { key: name, label: name, highlight: query.value, disabled: name === options.disabled, onClick: () => clicks.push(name) })),
        }),
    }));
    return { screen, focused, clicks, query };
}

async function renderOperatorMenu() {
    const checked = ref('gt');
    const onSubmit = vi.fn();
    const operators = [['eq', 'Gelijk aan'], ['gt', 'Groter dan'], ['lt', 'Kleiner dan'], ['empty', 'Is leeg']];
    const value = ref('7');
    const { screen, focused } = await renderFocused(defineComponent({
        setup: () => () => h(STMenu, { title: 'Leeftijd', submitLabel: 'Toepassen', onSubmit }, {
            // "Is leeg" needs no value, so the field disappears
            prefix: checked.value === 'empty' ? undefined : () => h(STMenuField, { 'label': 'Leeftijd', 'modelValue': value.value, 'onUpdate:modelValue': (v: string) => { value.value = v; } }),
            default: () => operators.map(([id, label]) => h(STMenuItem, { key: id, label, check: 'checkmark', checked: checked.value === id, onClick: () => { checked.value = id; } })),
        }),
    }), { global: { provide: { reactive_navigation_can_pop: true, reactive_navigation_pop: () => {} } } });
    return { screen, focused, checked, onSubmit, input: screen.container.querySelector('input')! };
}

test('keeps the focus in the search field and selects the first item', async () => {
    const { screen, focused } = await renderSearchMenu();
    const input = screen.container.querySelector('input')!;

    expect(focused).toBe(input);
    expect(selectedLabel(screen.container)).toBe('Kapoenen');
    const selected = screen.container.querySelector('[aria-selected=true]')!;
    expect(input.getAttribute('aria-activedescendant')).toBe(selected.id);
    expect(input.getAttribute('aria-controls')).toBe(screen.container.querySelector('[role=listbox]')!.id);
});

test('does not focus the search field on a touch screen, so the keyboard does not cover the list', async () => {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        expect(matchMedia('(pointer: coarse)').matches).toBe(true);
        const { screen, focused } = await renderSearchMenu();

        expect(focused).not.toBe(screen.container.querySelector('input'));
        expect(selectedLabel(screen.container)).toBe('Kapoenen');
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
});

test('moves the selection with the arrow keys and stops at the ends', async () => {
    const { screen } = await renderSearchMenu();

    expect(await press('ArrowDown')).toBe(true);
    expect(selectedLabel(screen.container)).toBe('Welpen');
    await press('ArrowDown');
    await press('ArrowDown');
    await press('ArrowDown');
    expect(selectedLabel(screen.container)).toBe('Givers');

    await press('ArrowUp');
    expect(selectedLabel(screen.container)).toBe('Jonggivers');
    await press('ArrowUp');
    await press('ArrowUp');
    await press('ArrowUp');
    expect(selectedLabel(screen.container)).toBe('Kapoenen');
    expect(document.activeElement?.tagName).toBe('INPUT');
});

test('skips disabled items', async () => {
    const { screen } = await renderSearchMenu({ disabled: 'Welpen' });

    await press('ArrowDown');
    expect(selectedLabel(screen.container)).toBe('Jonggivers');
});

test('clicks the selected item with Enter, and with space when the search field is empty', async () => {
    const { clicks, query } = await renderSearchMenu();

    await press('ArrowDown');
    expect(await press('Enter')).toBe(true);
    expect(clicks).toEqual(['Welpen']);

    expect(await press(' ')).toBe(true);
    expect(clicks).toEqual(['Welpen', 'Welpen']);

    // A space in a search query is text
    query.value = 'jong';
    await settle();
    (document.activeElement as HTMLInputElement).value = 'jong';
    expect(await press(' ')).toBe(false);
    expect(clicks).toEqual(['Welpen', 'Welpen']);
});

test('selects the first result again after the search query changes', async () => {
    const { screen } = await renderSearchMenu();

    await press('ArrowDown');
    await press('ArrowDown');
    expect(selectedLabel(screen.container)).toBe('Jonggivers');

    await screen.getByTestId('menu-search').fill('gi');
    await settle();
    expect(selectedLabel(screen.container)).toBe('Jonggivers');
    expect(screen.container.querySelector('[aria-selected=true] mark')?.textContent).toBe('gi');

    await press('ArrowDown');
    expect(selectedLabel(screen.container)).toBe('Givers');
    await screen.getByTestId('menu-search').fill('giv');
    await settle();
    expect(selectedLabel(screen.container)).toBe('Jonggivers');
});

test('selects an item when the mouse moves over it, without taking the focus from the search field', async () => {
    const { screen, clicks } = await renderSearchMenu();
    const item = screen.getByRole('option', { name: 'Jonggivers' });

    await item.hover();
    expect(selectedLabel(screen.container)).toBe('Jonggivers');
    expect(highlightedLabel(screen.container)).toBe('Jonggivers');
    await item.click();
    expect(clicks).toEqual(['Jonggivers']);
    expect(document.activeElement?.tagName).toBe('INPUT');
});

function highlightedLabel(container: HTMLElement) {
    return [...container.querySelectorAll('.st-menu-item[data-active] .label')].map(label => label.textContent).join(', ') || null;
}

function pointer(target: Element, type: string, pointerType: string) {
    target.dispatchEvent(new PointerEvent(type, { pointerType, bubbles: true, isPrimary: true }));
}

test('shows the background of the selected item only after a key, like :focus-visible', async () => {
    const { screen } = await renderSearchMenu();

    // Enter already chooses the first item, but it does not look selected yet
    expect(selectedLabel(screen.container)).toBe('Kapoenen');
    expect(highlightedLabel(screen.container)).toBe(null);

    await press('ArrowDown');
    expect(highlightedLabel(screen.container)).toBe('Welpen');
});

test('shows the background of the selected item after typing in the search field with a hardware keyboard', async () => {
    const { screen } = await renderSearchMenu();

    await press('w');
    expect(highlightedLabel(screen.container)).toBe('Kapoenen');
});

test('shows no selected item on a touch screen until an arrow key, and hides it again after a touch', async () => {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        const { screen, clicks } = await renderSearchMenu();
        const input = screen.container.querySelector('input')!;
        input.focus();

        // Typing on the on-screen keyboard
        await press('w');
        expect(highlightedLabel(screen.container)).toBe(null);

        // Only a hardware keyboard has arrow keys
        await press('ArrowDown');
        expect(highlightedLabel(screen.container)).toBe('Welpen');

        // A tap: the browser follows the touch with a mouse move and a click on the row
        const row = screen.getByRole('option', { name: 'Givers', exact: true }).element();
        pointer(row, 'pointerdown', 'touch');
        row.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
        pointer(row, 'pointermove', 'touch');
        (row as HTMLElement).click();
        await settle();
        expect(clicks).toEqual(['Givers']);
        expect(highlightedLabel(screen.container)).toBe(null);
        expect(selectedLabel(screen.container)).toBe('Welpen');
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
});

test('shows the selection in the next menu after a key, and starts without it once no menu is open', async () => {
    const first = await renderSearchMenu();
    await press('ArrowDown');
    expect(highlightedLabel(first.screen.container)).toBe('Welpen');

    // Like the next view in the same sheet, opened with Enter
    const next = await renderSearchMenu();
    expect(highlightedLabel(next.screen.container)).toBe('Kapoenen');

    await first.screen.unmount();
    await next.screen.unmount();
    const later = await renderSearchMenu();
    expect(highlightedLabel(later.screen.container)).toBe(null);
});

test('shows a message when there are no items', async () => {
    const { screen } = await renderSearchMenu();

    await screen.getByTestId('menu-search').fill('lidnummer');
    await settle();
    expect(screen.container.querySelectorAll('[role=option]')).toHaveLength(0);
    expect(screen.container.querySelector('.empty')?.textContent?.trim()).toBe('Geen resultaten');
});

test('starts in the field above the operators, without a selected operator', async () => {
    const { screen, focused, input } = await renderOperatorMenu();

    expect(focused).toBe(input);
    expect(selectedLabel(screen.container)).toBeNull();
});

test('leaves the field with arrow down and returns to it with arrow up from the first operator', async () => {
    const { screen, input } = await renderOperatorMenu();

    expect(await press('ArrowDown')).toBe(true);
    expect(selectedLabel(screen.container)).toBe('Gelijk aan');
    expect(document.activeElement?.getAttribute('role')).toBe('listbox');
    expect(document.activeElement?.getAttribute('aria-activedescendant')).toBe(screen.container.querySelector('[aria-selected=true]')!.id);

    await press('ArrowDown');
    expect(selectedLabel(screen.container)).toBe('Groter dan');
    await press('ArrowUp');
    expect(selectedLabel(screen.container)).toBe('Gelijk aan');

    await press('ArrowUp');
    expect(document.activeElement).toBe(input);
    expect(selectedLabel(screen.container)).toBeNull();
});

test('submits with Enter in the field', async () => {
    const { onSubmit } = await renderOperatorMenu();

    expect(await press('Enter')).toBe(true);
    expect(onSubmit).toHaveBeenCalledTimes(1);
});

test('checks an operator with Enter and submits with Enter on the checked operator', async () => {
    const { checked, onSubmit } = await renderOperatorMenu();

    await press('ArrowDown');
    await press('Enter');
    expect(checked.value).toBe('eq');
    expect(onSubmit).not.toHaveBeenCalled();

    await press('Enter');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(checked.value).toBe('eq');
});

test('checks an operator with a click and submits with a click on the checked operator', async () => {
    const { screen, checked, onSubmit } = await renderOperatorMenu();

    (screen.getByRole('option', { name: 'Gelijk aan' }).element() as HTMLElement).click();
    await settle();
    expect(checked.value).toBe('eq');
    expect(onSubmit).not.toHaveBeenCalled();

    (screen.getByRole('option', { name: 'Gelijk aan' }).element() as HTMLElement).click();
    await settle();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(checked.value).toBe('eq');
});

test('submits with the button below the list', async () => {
    const { screen, onSubmit } = await renderOperatorMenu();

    await screen.getByRole('button', { name: 'Toepassen' }).click();
    expect(onSubmit).toHaveBeenCalledTimes(1);
});

test('names the list after the title and groups items in sections', async () => {
    const screen = render(defineComponent({
        setup: () => () => h(STMenu, { title: 'Filters', icon: 'filter' }, () => [
            h(STMenuSection, null, () => h(STMenuItem, { label: 'Leeftijd' })),
            h(STMenuSection, { title: 'Geavanceerd' }, () => h(STMenuItem, { label: 'Filtergroep' })),
        ]),
    }));
    await settle();

    expect(screen.getByRole('listbox', { name: 'Filters' }).query()).not.toBeNull();
    expect(screen.getByRole('group', { name: 'Geavanceerd' }).query()).not.toBeNull();
    expect(screen.container.querySelector('.header .icon.filter')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Terug' }).query()).toBeNull();
});

test('shows a back arrow instead of the icon when there is a view to go back to', async () => {
    const pop = vi.fn();
    const screen = render(STMenu, {
        props: { title: 'Leeftijdsgroep', icon: 'group' },
        global: { provide: { reactive_navigation_can_pop: true, reactive_navigation_pop: pop } },
    });

    expect(screen.container.querySelector('.header .icon.group')).toBeNull();
    await screen.getByRole('button', { name: 'Terug' }).click();
    expect(pop).toHaveBeenCalledTimes(1);
    await screen.unmount();

    const withoutPop = render(STMenu, {
        props: { title: 'Leeftijdsgroep', icon: 'group', disablePop: true },
        global: { provide: { reactive_navigation_can_pop: true, reactive_navigation_pop: pop } },
    });
    expect(withoutPop.getByRole('button', { name: 'Terug' }).query()).toBeNull();
    expect(withoutPop.container.querySelector('.header .icon.group')).not.toBeNull();
});

test('leaves Enter and space on the back arrow and the button to those buttons', async () => {
    const { screen, checked, onSubmit } = await renderOperatorMenu();

    await press('ArrowDown');
    expect(selectedLabel(screen.container)).toBe('Gelijk aan');

    screen.getByRole('button', { name: 'Terug' }).element().focus();
    expect(await press('Enter')).toBe(false);
    expect(await press(' ')).toBe(false);
    expect(checked.value).toBe('gt');

    screen.getByRole('button', { name: 'Toepassen' }).element().focus();
    expect(await press('Enter')).toBe(false);
    expect(checked.value).toBe('gt');
    expect(onSubmit).not.toHaveBeenCalled();
});

test('moves the focus to the list and selects the first operator when the focused field disappears', async () => {
    const { screen, checked } = await renderOperatorMenu();

    // A click on an item keeps the focus where it was
    (screen.getByRole('option', { name: 'Is leeg' }).element() as HTMLElement).click();
    await settle();
    expect(checked.value).toBe('empty');
    expect(screen.container.querySelector('input')).toBeNull();
    expect(document.activeElement?.getAttribute('role')).toBe('listbox');
    expect(selectedLabel(screen.container)).toBe('Gelijk aan');

    await press('ArrowDown');
    expect(selectedLabel(screen.container)).toBe('Groter dan');
});

test('selects another item when the selected item becomes disabled', async () => {
    const disabled = ref(false);
    const { screen } = await renderFocused(defineComponent({
        setup: () => () => h(STMenu, { label: 'Leeftijdsgroepen' }, {
            prefix: () => h(STMenuSearch),
            default: () => groups.map(name => h(STMenuItem, { key: name, label: name, disabled: name === 'Kapoenen' && disabled.value })),
        }),
    }));
    expect(selectedLabel(screen.container)).toBe('Kapoenen');

    disabled.value = true;
    await settle();
    await settle();
    expect(selectedLabel(screen.container)).toBe('Welpen');
});

test('shows its own text for an empty list instead of Geen resultaten, also without a search field', async () => {
    const withSearch = render(STMenu, {
        props: { title: 'Artikel', emptyText: 'Deze webshop heeft nog geen artikels' },
        slots: { prefix: () => h(STMenuSearch) },
    });
    const withoutSearch = render(STMenu, { props: { label: 'Artikel', emptyText: 'Deze webshop heeft nog geen artikels' } });
    await settle();

    for (const screen of [withSearch, withoutSearch]) {
        expect(screen.container.querySelector('.empty')?.textContent?.trim()).toBe('Deze webshop heeft nog geen artikels');
    }
});

test('names the list with the label when there is no title, and only shows the empty message with a search field', async () => {
    const screen = render(STMenu, { props: { label: 'Filters' } });
    await settle();

    expect(screen.container.querySelector('[role=listbox]')?.getAttribute('aria-label')).toBe('Filters');
    expect(screen.container.querySelector('.empty')).toBeNull();
});

test('uses Zoeken as the default placeholder of the search field', async () => {
    const { screen } = await renderSearchMenu();
    const input = screen.container.querySelector('input')!;

    expect(input.placeholder).toBe('Zoeken');
    expect(input.getAttribute('aria-label')).toBe('Zoeken');
});

test('uses a custom input in the field slot as the first position of the list', async () => {
    const onSubmit = vi.fn();
    const { screen, focused } = await renderFocused(defineComponent({
        setup: () => () => h(STMenu, { title: 'Geboortedatum', onSubmit }, {
            prefix: () => h(STMenuField, null, () => h('input', { 'class': 'custom', 'aria-label': 'Datum' })),
            default: () => [h(STMenuItem, { label: 'Na', check: 'checkmark', checked: true })],
        }),
    }));
    const input = screen.container.querySelector('input.custom');

    expect(focused).toBe(input);
    await press('ArrowDown');
    expect(selectedLabel(screen.container)).toBe('Na');
    await press('ArrowUp');
    expect(document.activeElement).toBe(input);
    await press('Enter');
    expect(onSubmit).toHaveBeenCalledTimes(1);
});

test('marks the field as invalid', () => {
    const screen = render(defineComponent({
        setup: () => () => h(STMenu, null, {
            prefix: () => h(STMenuField, { label: 'Leeftijd', invalid: true }),
            default: () => [h(STMenuItem, { label: 'Gelijk aan', check: 'checkmark', checked: true })],
        }),
    }));

    expect(screen.container.querySelector('input')!.getAttribute('aria-invalid')).toBe('true');
});

test('focuses the search field again when the view shows again', async () => {
    const shown = ref(true);
    const Menu = defineComponent({
        name: 'ExampleMenu',
        setup: () => () => h(STMenu, { label: 'Leeftijdsgroepen' }, {
            prefix: () => h(STMenuSearch),
            default: () => groups.map(name => h(STMenuItem, { key: name, label: name })),
        }),
    });
    const screen = render(defineComponent({
        setup: () => () => h(KeepAlive, null, shown.value ? h(Menu) : h('button', { type: 'button' }, 'Andere view')),
    }));
    await settle();

    shown.value = false;
    await settle();
    screen.getByRole('button', { name: 'Andere view' }).element().focus();

    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    shown.value = true;
    await settle();
    expect(focus.mock.contexts.at(-1)).toBe(screen.container.querySelector('input'));
    focus.mockRestore();
});

test('focuses the list when the menu has no search or input field, so the keys work right away', async () => {
    const checked = ref('empty');
    const onSubmit = vi.fn();
    const { screen, focused } = await renderFocused(defineComponent({
        setup: () => () => h(STMenu, { title: 'Naam', onSubmit }, () => [
            h(STMenuItem, { label: 'Bevat', check: 'checkmark', checked: checked.value === 'contains', onClick: () => { checked.value = 'contains'; } }),
            h(STMenuItem, { label: 'Is leeg', check: 'checkmark', checked: checked.value === 'empty', onClick: () => { checked.value = 'empty'; } }),
        ]),
    }));

    expect(focused).toBe(screen.container.querySelector('[role=listbox]'));
    expect(selectedLabel(screen.container)).toBe('Bevat');
    await press('ArrowDown');
    expect(selectedLabel(screen.container)).toBe('Is leeg');
    await press('Enter');
    expect(onSubmit).toHaveBeenCalledTimes(1);
});

test('toggles a checkbox item with space while the list has the focus, and only clicks a checked checkmark item with space', async () => {
    const clicks: string[] = [];
    const onSubmit = vi.fn();
    const { screen } = await renderFocused(defineComponent({
        setup: () => () => h(STMenu, { title: 'Leeftijdsgroep', onSubmit }, () => [
            h(STMenuItem, { label: 'Kapoenen', check: 'checkbox', checked: false, onClick: () => clicks.push('Kapoenen') }),
            h(STMenuItem, { label: 'Groter dan', check: 'checkmark', checked: true, onClick: () => clicks.push('Groter dan') }),
        ]),
    }));

    expect(document.activeElement).toBe(screen.container.querySelector('[role=listbox]'));
    expect(await press(' ')).toBe(true);
    expect(clicks).toEqual(['Kapoenen']);

    await press('ArrowDown');
    await press(' ');
    expect(clicks).toEqual(['Kapoenen', 'Groter dan']);
    expect(onSubmit).not.toHaveBeenCalled();
});

test('takes the width a positionable sheet sets and at most the height of the modal, so the list scrolls', async () => {
    const screen = render(defineComponent({
        setup: () => () => h('div', { style: '--st-menu-sheet-width: 270px; --popup-height: 200px' }, [
            h(STMenu, { label: 'Filters' }, () => Array.from({ length: 30 }, (_, index) => h(STMenuItem, { key: index, label: `Filter ${index}` }))),
        ]),
    }));
    await settle();
    const menu = screen.container.querySelector('.st-menu') as HTMLElement;
    const body = screen.container.querySelector('.st-menu .body') as HTMLElement;

    expect(menu.getBoundingClientRect().width).toBe(270);
    expect(menu.getBoundingClientRect().height).toBe(200);
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
});

test('scrolls the content above the items with the items, while the header and the button stay in place', async () => {
    const screen = render(defineComponent({
        setup: () => () => h('div', { style: '--st-menu-sheet-width: 270px; --popup-height: 300px' }, [
            h(STMenu, { title: 'Filtergroep', submitLabel: 'Toepassen' }, {
                'list-prefix': () => Array.from({ length: 30 }, (_, index) => h('p', { key: index, style: 'height: 30px; margin: 0' }, `Voorwaarde ${index}`)),
                'default': () => [h(STMenuItem, { label: 'Kapoenen' })],
            }),
        ]),
    }));
    await settle();
    const menu = screen.container.querySelector('.st-menu') as HTMLElement;
    const body = screen.container.querySelector('.st-menu .body') as HTMLElement;
    const menuBounds = menu.getBoundingClientRect();

    expect(menuBounds.height).toBe(300);
    expect(body.querySelector('.list-prefix')?.textContent).toContain('Voorwaarde 29');
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);

    body.scrollTop = body.scrollHeight;
    await expect.element(screen.getByRole('heading', { name: 'Filtergroep' })).toBeInViewport();
    const header = screen.getByRole('heading', { name: 'Filtergroep' }).element().getBoundingClientRect();
    const button = screen.getByRole('button', { name: 'Toepassen' }).element().getBoundingClientRect();
    expect(header.top).toBeGreaterThanOrEqual(menuBounds.top);
    expect(button.bottom).toBeLessThanOrEqual(menuBounds.bottom);
    expect(body.getBoundingClientRect().bottom).toBeLessThanOrEqual(button.top);
    expect(screen.getByRole('option', { name: 'Kapoenen' }).element().getBoundingClientRect().bottom).toBeLessThanOrEqual(button.top);
});

test('scrolls the menu to what gets the focus above the items, also when it is focused without scrolling', async () => {
    const screen = render(defineComponent({
        setup: () => () => h('div', { style: '--popup-height: 300px' }, [
            h(STMenu, { title: 'Filtergroep' }, {
                'list-prefix': () => [
                    ...Array.from({ length: 30 }, (_, index) => h('p', { key: index, style: 'height: 30px; margin: 0' }, `Voorwaarde ${index}`)),
                    h('button', { type: 'button' }, 'Filter'),
                ],
            }),
        ]),
    }));
    await settle();
    const body = screen.container.querySelector('.st-menu .body') as HTMLElement;
    const button = screen.getByRole('button', { name: 'Filter' }).element() as HTMLElement;
    expect(body.scrollTop).toBe(0);

    button.focus({ preventScroll: true });
    expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(body.getBoundingClientRect().bottom);
    expect(button.getBoundingClientRect().top).toBeGreaterThanOrEqual(body.getBoundingClientRect().top);

    (screen.getByText('Voorwaarde 0').element() as HTMLElement).tabIndex = -1;
    (screen.getByText('Voorwaarde 0').element() as HTMLElement).focus({ preventScroll: true });
    expect(body.scrollTop).toBe(0);
});

test('a wide menu takes the wide width of a positionable sheet, and otherwise the width of the sheet or its container', async () => {
    const widths: Record<string, string> = {
        'wide sheet': '--st-menu-sheet-width: 270px; --st-menu-sheet-wide-width: 400px; width: 500px',
        'sheet': '--st-menu-sheet-width: 270px; width: 500px',
        'bottom sheet': 'width: 320px',
    };
    const screen = render(defineComponent({
        setup: () => () => Object.entries(widths).map(([name, style]) => h('div', { key: name, style }, [
            h(STMenu, { label: name, width: 'wide' }, () => [h(STMenuItem, { label: 'Kapoenen' })]),
        ])),
    }));
    await settle();
    const width = (name: string) => screen.getByRole('listbox', { name, exact: true }).element().closest('.st-menu')!.getBoundingClientRect().width;

    expect(width('wide sheet')).toBe(400);
    expect(width('sheet')).toBe(270);
    expect(width('bottom sheet')).toBe(320);
});

test('ignores the sheet width of the app and the height of the viewport outside a positionable sheet', async () => {
    const screen = render(defineComponent({
        // The webshop sets a sheet width on the body
        setup: () => () => h('div', { style: '--st-sheet-width: 450px; --vh: 10px; width: 300px; height: 150px' }, [
            h(STMenu, { label: 'Filters' }, () => Array.from({ length: 30 }, (_, index) => h(STMenuItem, { key: index, label: `Filter ${index}` }))),
        ]),
    }));
    await settle();
    const menu = screen.container.querySelector('.st-menu') as HTMLElement;

    expect(menu.getBoundingClientRect().width).toBe(300);
    expect(menu.getBoundingClientRect().height).toBe(150);
});

test('shows a spinner instead of the empty message while loading, and reports when the spinner scrolls into view', async () => {
    const reached: boolean[] = [];
    const loading = ref(true);
    const count = ref(0);
    const screen = render(defineComponent({
        setup: () => () => h('div', { style: '--popup-height: 200px' }, [
            h(STMenu, { 'label': 'Activiteiten', 'loading': loading.value, 'onReach-end': (value: boolean) => reached.push(value) }, {
                prefix: () => h(STMenuSearch),
                default: () => Array.from({ length: count.value }, (_, index) => h(STMenuItem, { key: index, label: `Activiteit ${index}` })),
            }),
        ]),
    }));
    await settle();

    await expect.element(screen.getByRole('status', { name: 'Bezig met laden...' })).toBeVisible();
    expect(screen.container.querySelector('.empty')).toBeNull();
    await expect.poll(() => reached).toEqual([true]);

    // A full page pushes the spinner out of view
    count.value = 30;
    await expect.poll(() => reached).toEqual([true, false]);

    const body = screen.container.querySelector('.st-menu .body') as HTMLElement;
    body.scrollTop = body.scrollHeight;
    await expect.poll(() => reached).toEqual([true, false, true]);

    // Everything loaded
    loading.value = false;
    await expect.poll(() => reached).toEqual([true, false, true, false]);
    expect(screen.container.querySelector('.loader')).toBeNull();
});

test('shows the empty message when nothing matches after loading', async () => {
    const screen = render(defineComponent({
        setup: () => () => h(STMenu, { label: 'Activiteiten', loading: false }, { prefix: () => h(STMenuSearch) }),
    }));
    await settle();

    await expect.element(screen.getByText('Geen resultaten')).toBeVisible();
});

test('keeps native controls in the prefix independent from the keyboard selection', async () => {
    const choose = vi.fn();
    const screen = render(STMenu, {
        props: { title: 'Weergave' },
        slots: {
            prefix: () => h('select', { 'aria-label': 'Groeperen' }, [h('option', 'Status')]),
            default: () => h(STMenuItem, { label: 'Naam', onClick: choose }),
        },
    });
    const select = screen.getByRole('combobox').element();
    expect(select.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))).toBe(true);
    expect(choose).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox').element().tabIndex).toBe(0);
});

async function renderSubMenu(prefix: 'search' | 'field' | 'none', options: { canPop?: boolean } = {}) {
    const pop = vi.fn();
    const text = ref('');
    const clicks: string[] = [];
    const prefixes = {
        search: () => h(STMenuSearch, { 'modelValue': text.value, 'onUpdate:modelValue': (value: string) => { text.value = value; } }),
        field: () => h(STMenuField, { 'label': 'Leeftijd', 'modelValue': text.value, 'onUpdate:modelValue': (value: string) => { text.value = value; } }),
        none: undefined,
    };
    const { screen } = await renderFocused(defineComponent({
        setup: () => () => h(STMenu, { title: 'Leeftijdsgroep' }, {
            prefix: prefixes[prefix],
            default: () => groups.map(name => h(STMenuItem, { key: name, label: name, check: 'checkbox', onClick: () => clicks.push(name) })),
        }),
    }), { global: { provide: { reactive_navigation_can_pop: options.canPop ?? true, reactive_navigation_pop: pop } } });
    return { screen, pop, text, clicks };
}

/** The box around the center of the element in which a tap lands on that element, measured in steps of half a pixel. */
function touchArea(element: Element) {
    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const reach = (dx: number, dy: number) => {
        let distance = 0;
        while (distance < 100 && element.contains(document.elementFromPoint(x + dx * (distance + 0.5), y + dy * (distance + 0.5)))) {
            distance += 0.5;
        }
        return distance;
    };
    const area = { left: x - reach(-1, 0), right: x + reach(1, 0), top: y - reach(0, -1), bottom: y + reach(0, 1) };
    const corners = [[area.left, area.top], [area.right, area.top], [area.left, area.bottom], [area.right, area.bottom]]
        .map(([cornerX, cornerY]) => element.contains(document.elementFromPoint(cornerX, cornerY)));
    return { ...area, width: area.right - area.left, height: area.bottom - area.top, corners };
}

test.each(['web', 'android'] as const)('gives the back arrow a touch area of at least 44 × 44 px on %s touch screens, within the header', async (platform) => {
    document.body.classList.toggle('web-android', platform === 'android');
    try {
        for (const prefix of ['search', 'field'] as const) {
            const { screen } = await renderSubMenu(prefix);
            // Room around the menu, so every point of the touch area lies inside the viewport
            screen.container.style.padding = '50px';
            const back = screen.getByRole('button', { name: 'Terug' }).element();
            const header = back.closest('.header')!.getBoundingClientRect();

            expect(header.height).toBe(40);
            expect(touchArea(back).width).toBeLessThan(44);

            await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
            try {
                expect(matchMedia('(pointer: coarse)').matches).toBe(true);
                // The arrow grows once the menu notices the touch screen
                await expect.poll(() => getComputedStyle(back).width).toBe('24px');
                const area = touchArea(back);
                expect(area.width).toBeGreaterThanOrEqual(44);
                expect(area.height).toBeGreaterThanOrEqual(44);
                expect(area.corners).toEqual([true, true, true, true]);
                // A bottom sheet has its handle right above the header
                for (const x of [area.left + 1, area.left + 20, area.right - 1]) {
                    expect(back.contains(document.elementFromPoint(x, header.top - 1))).toBe(false);
                }
                // The arrow itself is 24 px, one step larger than with a mouse: the padding around it is the touch area
                expect(getComputedStyle(back).width).toBe('24px');
                // The header grows downwards for the larger title, so its top stays right below the handle
                const touchHeader = back.closest('.header')!.getBoundingClientRect();
                expect(touchHeader.height).toBe(48);
                expect(touchHeader.top).toBe(header.top);
                expect(area.top).toBeGreaterThanOrEqual(touchHeader.top);
                expect(area.bottom).toBeLessThanOrEqual(touchHeader.bottom);
            } finally {
                await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
            }
            await screen.unmount();
        }
    } finally {
        document.body.classList.remove('web-android');
    }
});

test('shows a larger title and back arrow on touch screens', async () => {
    const { screen } = await renderSubMenu('search');
    const back = screen.getByRole('button', { name: 'Terug' }).element();
    const title = screen.container.querySelector('.header > .title')!;
    expect(getComputedStyle(back).width).toBe('20px');
    expect(getComputedStyle(title).fontSize).toBe('14px');
    expect(back.closest('.header')!.getBoundingClientRect().height).toBe(40);

    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        await expect.poll(() => getComputedStyle(back).width).toBe('24px');
        expect(back.getAttribute('data-size')).toBe('medium');
        // Closer to the titles of the views on a phone, which are 26 or 28 px
        expect(getComputedStyle(title).fontSize).toBe('20px');
        expect(getComputedStyle(title).fontWeight).toBe('600');
        // Both stay centered in the 47 px above the border of the header
        const header = back.closest('.header')!.getBoundingClientRect();
        expect(header.height).toBe(48);
        const arrow = back.getBoundingClientRect();
        const arrowTop = arrow.top + parseFloat(getComputedStyle(back).paddingTop);
        expect(arrowTop - header.top).toBeCloseTo(11.5, 0);
        const titleBox = title.getBoundingClientRect();
        expect(titleBox.top + titleBox.height / 2 - header.top).toBeCloseTo(23.5, 0);
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
});

test('draws the hit animation of the back arrow on the arrow on Android touch screens', async () => {
    document.body.classList.add('web-android');
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        const { screen } = await renderSubMenu('search');
        const back = screen.getByRole('button', { name: 'Terug' }).element();
        const header = back.closest('.header')!;

        // The circle is centered in its containing block: the button, or the header when the button is static
        const style = getComputedStyle(back);
        const container = style.position === 'static' ? header : back;
        const origin = container.getBoundingClientRect();
        const hit = getComputedStyle(back, '::after');
        const hitCenter = [origin.left + parseFloat(hit.left), origin.top + parseFloat(hit.top)];

        const rect = back.getBoundingClientRect();
        const arrowCenter = [
            rect.left + parseFloat(style.paddingLeft) + parseFloat(style.width) / 2,
            rect.top + parseFloat(style.paddingTop) + parseFloat(style.height) / 2,
        ];
        expect(hit.width).toBe('48px');
        // The padding of the button is the touch area: the circle grows above the header while it shows
        expect(hit.pointerEvents).toBe('none');
        expect(hitCenter[0]).toBeCloseTo(arrowCenter[0], 0);
        expect(hitCenter[1]).toBeCloseTo(arrowCenter[1], 0);
    } finally {
        document.body.classList.remove('web-android');
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
});

/** Types in the focused input like a person: the value changes and the input event updates the v-model. */
async function type(value: string) {
    const input = document.activeElement as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
}

test('goes back to the previous view with Escape, from the search field, the input field and the list', async () => {
    for (const prefix of ['search', 'field', 'none'] as const) {
        const { screen, pop } = await renderSubMenu(prefix);

        expect(await press('Escape')).toBe(true);
        expect(pop).toHaveBeenCalledTimes(1);
        await screen.unmount();
    }
});

test('leaves Escape to the sheet around the menu when there is no view to go back to, so the sheet closes', async () => {
    const { pop } = await renderSubMenu('search', { canPop: false });

    expect(await press('Escape')).toBe(false);
    expect(pop).not.toHaveBeenCalled();
});

test('clears the search query with the first Escape, and goes back with the next one', async () => {
    const { text, pop } = await renderSubMenu('search');
    await type('kap');

    expect(await press('Escape')).toBe(true);
    expect(text.value).toBe('');
    expect(pop).not.toHaveBeenCalled();

    await press('Escape');
    expect(pop).toHaveBeenCalledTimes(1);
});

test('goes back with Backspace in an empty search or input field, and leaves Backspace to the field while it has text', async () => {
    for (const prefix of ['search', 'field'] as const) {
        const { screen, pop } = await renderSubMenu(prefix);
        await type('7');

        expect(await press('Backspace')).toBe(false);
        expect(pop).not.toHaveBeenCalled();

        await type('');
        expect(await press('Backspace')).toBe(true);
        expect(pop).toHaveBeenCalledTimes(1);
        await screen.unmount();
    }
});

test('does not go back while Backspace is held down to clear the field', async () => {
    const { pop } = await renderSubMenu('field');

    const handled = !document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', repeat: true, bubbles: true, cancelable: true }));
    expect(handled).toBe(true);
    expect(pop).not.toHaveBeenCalled();
});

test('keeps Backspace in the first view, where there is nothing to go back to', async () => {
    const { pop } = await renderSubMenu('search', { canPop: false });

    expect(await press('Backspace')).toBe(false);
    expect(pop).not.toHaveBeenCalled();
});

test('continues typing in the field when a key is pressed while an operator is selected', async () => {
    const { screen, input } = await renderOperatorMenu();

    // Real key presses: the browser types the key in the element that has the focus after the keydown
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement?.getAttribute('role')).toBe('listbox');
    expect(selectedLabel(screen.container)).toBe('Gelijk aan');

    await userEvent.keyboard('8');
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('78');
    expect(selectedLabel(screen.container)).toBeNull();

    await userEvent.keyboard('{ArrowDown}{Backspace}');
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('7');
});

test('ticks the selected value with a space after a search query, unless a value continues with a space after it', async () => {
    const values = ['Kapoenen', 'Jong Givers', 'Jonggivers'];
    const clicks: string[] = [];
    const query = ref('');
    await renderFocused(defineComponent({
        setup: () => () => h(STMenu, { title: 'Leeftijdsgroep' }, {
            prefix: () => h(STMenuSearch, { 'modelValue': query.value, 'onUpdate:modelValue': (value: string) => { query.value = value; } }),
            default: () => values
                .filter(name => name.toLowerCase().includes(query.value.trim().toLowerCase()))
                .map(name => h(STMenuItem, { key: name, label: name, check: 'checkbox', onClick: () => clicks.push(name) })),
        }),
    }));

    await type('kap');
    expect(await press(' ')).toBe(true);
    expect(clicks).toEqual(['Kapoenen']);

    await type('jong');
    expect(await press(' ')).toBe(false);
    expect(clicks).toEqual(['Kapoenen']);

    // The query is trimmed: a second space after “jong” is still text, and a space before “kap” changes nothing
    await type('jong ');
    expect(await press(' ')).toBe(false);
    await type(' kap');
    expect(await press(' ')).toBe(true);
    expect(clicks).toEqual(['Kapoenen', 'Kapoenen']);
});

describe('a space or Enter typed while the server searches, before a value is selected', () => {
    const values = ['Kapoenen', 'Welpen', 'Jong Givers'];

    /** Like a relation filter: a new query empties the list until the results of the server are there. */
    async function renderServerSearch() {
        const clicks: string[] = [];
        const query = ref('');
        const loading = ref(false);
        const results = ref(values);
        await renderFocused(defineComponent({
            setup: () => () => h(STMenu, { title: 'Leeftijdsgroep', loading: loading.value }, {
                prefix: () => h(STMenuSearch, { 'modelValue': query.value, 'onUpdate:modelValue': (value: string) => {
                    query.value = value;
                    loading.value = true;
                    results.value = [];
                } }),
                default: () => results.value.map(name => h(STMenuItem, { key: name, label: name, check: 'checkbox', onClick: () => clicks.push(name) })),
            }),
        }));
        const respond = async (names = values.filter(name => name.toLowerCase().includes(query.value.trim().toLowerCase()))) => {
            results.value = names;
            loading.value = false;
            await settle();
        };
        return { clicks, query, respond };
    }

    test('ticks the first result once it is there', async () => {
        const { clicks, query, respond } = await renderServerSearch();

        await type('kap');
        expect(await press(' ')).toBe(true);
        expect(query.value).toBe('kap');
        expect(clicks).toEqual([]);

        await respond();
        expect(clicks).toEqual(['Kapoenen']);
        expect(query.value).toBe('kap');
    });

    test('types the space when a result continues with a space after the query, or nothing matches', async () => {
        const { clicks, query, respond } = await renderServerSearch();

        await type('jong');
        expect(await press(' ')).toBe(true);
        await respond();
        expect(query.value).toBe('jong ');

        await type('xyz');
        expect(await press(' ')).toBe(true);
        await respond();
        expect(query.value).toBe('xyz ');
        expect(clicks).toEqual([]);
    });

    test('types the space before the next character when typing goes on before the results are there', async () => {
        const { clicks, query, respond } = await renderServerSearch();

        await type('jong');
        await userEvent.keyboard(' g');
        expect(query.value).toBe('jong g');

        await respond();
        expect(query.value).toBe('jong g');
        expect(clicks).toEqual([]);
    });

    test('forgets the space when Escape clears the query before the results are there', async () => {
        const { clicks, query, respond } = await renderServerSearch();

        await type('kap');
        expect(await press(' ')).toBe(true);
        await press('Escape');
        expect(query.value).toBe('');

        await respond();
        expect(query.value).toBe('');
        expect(clicks).toEqual([]);
    });

    test('chooses the first result with an Enter typed before it is there', async () => {
        const { clicks, query, respond } = await renderServerSearch();

        await type('kap');
        expect(await press('Enter')).toBe(true);
        expect(clicks).toEqual([]);

        await respond();
        expect(clicks).toEqual(['Kapoenen']);
        expect(query.value).toBe('kap');
    });

    test('forgets an Enter when typing goes on before the results are there', async () => {
        const { clicks, respond } = await renderServerSearch();

        await type('kap');
        await press('Enter');
        // A key that does not change the query yet, such as the start of a longer search
        await press('x');
        await respond();
        expect(clicks).toEqual([]);
    });

    test('forgets an Enter when Escape clears the query before the results are there', async () => {
        const { clicks, query, respond } = await renderServerSearch();

        await type('kap');
        await press('Enter');
        await press('Escape');
        expect(query.value).toBe('');
        await respond();
        expect(clicks).toEqual([]);
    });

    test('forgets an Enter when nothing matches, also when results show later', async () => {
        const { clicks, respond } = await renderServerSearch();

        await type('xyz');
        await press('Enter');
        await respond();
        await respond(['Kapoenen']);
        expect(clicks).toEqual([]);
    });
});

test('selects the item that opened the next view again when the menu shows again, also when the list rendered again', async () => {
    const shown = ref(true);
    const query = ref('');
    const opened: string[] = [];
    const Menu = defineComponent({
        name: 'ExampleMenu',
        setup: () => () => h(STMenu, { label: 'Filters' }, {
            prefix: () => h(STMenuSearch, { 'modelValue': query.value, 'onUpdate:modelValue': (value: string) => { query.value = value; } }),
            // Like the sections of the filter sheet, the items render in another parent while searching
            default: () => h(STMenuSection, { key: query.value ? 'results' : 'all' }, () => groups
                .filter(name => name.toLowerCase().includes(query.value.toLowerCase()))
                .map(name => h(STMenuItem, { key: name, value: name, label: name, onClick: () => {
                    opened.push(name);
                    shown.value = false;
                } }))),
        }),
    });
    const screen = render(defineComponent({
        setup: () => () => h(KeepAlive, null, shown.value ? h(Menu) : h('p', 'Andere view')),
    }));
    await settle();
    screen.container.querySelector('input')!.focus();

    await type('giv');
    await press('ArrowDown');
    expect(selectedLabel(screen.container)).toBe('Givers');
    await press('Enter');
    expect(opened).toEqual(['Givers']);

    // The view that opened clears the query, e.g. after it saved a filter
    query.value = '';
    await settle();
    shown.value = true;
    await settle();
    await settle();

    expect(selectedLabel(screen.container)).toBe('Givers');
});

test('leaves Escape and Backspace to what covers the menu, such as the calendar of a date field', async () => {
    const pop = vi.fn();
    await renderFocused(defineComponent({
        setup: () => () => h(STMenu, { title: 'Geboortedatum' }, {
            prefix: () => h(STMenuField, { label: 'Geboortedatum' }),
            default: () => h(STMenuItem, { label: 'Gelijk aan', check: 'checkmark' }),
        }),
    }), { global: { provide: { reactive_navigation_can_pop: true, reactive_navigation_pop: pop, reactive_navigation_focused: false } } });

    expect(await press('Escape')).toBe(false);
    expect(await press('Backspace')).toBe(false);
    expect(pop).not.toHaveBeenCalled();
});

test('ignores Backspace that is still held down after going back, so the search query of the menu stays', async () => {
    const shown = ref(true);
    const Menu = defineComponent({
        name: 'ExampleMenu',
        setup: () => () => h(STMenu, { label: 'Filters' }, {
            prefix: () => h(STMenuSearch),
            default: () => groups.map(name => h(STMenuItem, { key: name, label: name })),
        }),
    });
    const screen = render(defineComponent({
        setup: () => () => h(KeepAlive, null, shown.value ? h(Menu) : h('p', 'Andere view')),
    }));
    await settle();
    screen.container.querySelector('input')!.focus();
    await type('straat');

    shown.value = false;
    await settle();
    shown.value = true;
    await settle();
    const input = screen.container.querySelector('input')!;
    input.focus();

    const held = () => !input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', repeat: true, bubbles: true, cancelable: true }));
    expect(held()).toBe(true);
    // A new press deletes again
    expect(await press('Backspace')).toBe(false);
    expect(held()).toBe(false);
});

test('keeps the search query when Escape is still held down after going back', async () => {
    const query = ref('straat');
    await renderFocused(defineComponent({
        setup: () => () => h(STMenu, { label: 'Filters' }, {
            prefix: () => h(STMenuSearch, { 'modelValue': query.value, 'onUpdate:modelValue': (value: string) => { query.value = value; } }),
            default: () => groups.map(name => h(STMenuItem, { key: name, label: name })),
        }),
    }));

    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', repeat: true, bubbles: true, cancelable: true }));
    await settle();
    expect(query.value).toBe('straat');

    expect(await press('Escape')).toBe(true);
    expect(query.value).toBe('');
});

test('selects the item that opened the next view again by its id when it has no value', async () => {
    const shown = ref(true);
    const Menu = defineComponent({
        name: 'ExampleMenu',
        setup: () => () => h(STMenu, { label: 'Filters' }, {
            prefix: () => h(STMenuSearch),
            default: () => groups.map(name => h(STMenuItem, { key: name, label: name, onClick: () => { shown.value = false; } })),
        }),
    });
    const screen = render(defineComponent({
        setup: () => () => h(KeepAlive, null, shown.value ? h(Menu) : h('p', 'Andere view')),
    }));
    await settle();
    screen.container.querySelector('input')!.focus();

    await press('ArrowDown');
    await press('ArrowDown');
    await press('Enter');
    shown.value = true;
    await settle();
    await settle();

    expect(selectedLabel(screen.container)).toBe('Jonggivers');
});

test('counts a custom field as empty without text in its inputs and editable text, ignoring checkboxes', async () => {
    const pop = vi.fn();
    const text = ref('Gent');
    await renderFocused(defineComponent({
        setup: () => () => h(STMenu, { title: 'Gemeente' }, {
            prefix: () => h(STMenuField, null, () => [
                h('div', { contenteditable: 'true', textContent: text.value }),
                h('input', { 'type': 'checkbox', 'aria-label': 'Exact' }),
            ]),
            default: () => h(STMenuItem, { label: 'Bevat', check: 'checkmark' }),
        }),
    }), { global: { provide: { reactive_navigation_can_pop: true, reactive_navigation_pop: pop } } });
    const editable = document.querySelector<HTMLElement>('[contenteditable]')!;
    editable.focus();

    expect(await press('Backspace')).toBe(false);
    text.value = '';
    await settle();
    expect(await press('Backspace')).toBe(true);
    expect(pop).toHaveBeenCalledTimes(1);
});

test('starts below the top safe area, such as the handle of a bottom sheet', async () => {
    const screen = render(defineComponent({
        setup: () => () => h('div', { style: '--st-safe-area-top: 20px' }, [
            h(STMenu, { title: 'Leeftijdsgroep' }, { default: () => groups.map(name => h(STMenuItem, { key: name, label: name })) }),
        ]),
    }));
    const menu = screen.container.querySelector<HTMLElement>('.st-menu')!;
    const header = menu.querySelector<HTMLElement>('.header')!;

    expect(header.getBoundingClientRect().top - menu.getBoundingClientRect().top).toBe(20);
});

test('fits the room of a bottom sheet: the list scrolls, and the bottom stays above the keyboard', async () => {
    const many = Array.from({ length: 40 }, (_, index) => `Groep ${index}`);
    const screen = render(defineComponent({
        setup: () => () => h('div', { style: '--st-bottom-sheet-content-max-height: 300px; --keyboard-height: 30px; --st-safe-area-bottom: 10px' }, [
            h(STMenu, { title: 'Leeftijdsgroep', submitLabel: 'Toepassen' }, { default: () => many.map(name => h(STMenuItem, { key: name, label: name })) }),
        ]),
    }));
    const menu = screen.container.querySelector<HTMLElement>('.st-menu')!;
    const body = menu.querySelector<HTMLElement>('.body')!;
    const button = menu.querySelector<HTMLElement>('.footer .st-button')!;

    expect(menu.getBoundingClientRect().height).toBe(300);
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    // The footer pads the keyboard below its button, so the list ends above the button
    expect(menu.getBoundingClientRect().bottom - button.getBoundingClientRect().bottom).toBe(30 + 8);
    expect(body.getBoundingClientRect().bottom).toBeLessThanOrEqual(button.getBoundingClientRect().top);
    expect(getComputedStyle(body).scrollPaddingBottom).toBe('auto');
});

describe('in a bottom sheet', () => {
    const many = Array.from({ length: 40 }, (_, index) => `Groep ${index}`);

    function renderInSheet(sheetViewport: { height: number; top: number; bottom: number }) {
        const screen = render(defineComponent({
            setup: () => () => h(STBottomSheet, { label: 'Filters', viewport: sheetViewport }, {
                default: () => h(STMenu, { title: 'Filters' }, { default: () => many.map(name => h(STMenuItem, { key: name, label: name })) }),
            }),
        }));
        // The apps set this from env(safe-area-inset-bottom), which is 0 in the test browser
        screen.container.style.setProperty('--st-safe-area-bottom', '34px');
        const surface = screen.container.querySelector<HTMLElement>('[role=dialog]')!;
        const body = screen.container.querySelector<HTMLElement>('.st-menu > .body')!;
        const items = screen.container.querySelectorAll<HTMLElement>('.st-menu-item');
        return { surface, body, last: items[items.length - 1] };
    }

    test('runs on below the keyboard and pads it at the end of the list, so the last item scrolls above it', () => {
        const height = window.innerHeight;
        const keyboard = 300;
        const { surface, body, last } = renderInSheet({ height, top: 0, bottom: keyboard });

        expect(surface.getBoundingClientRect().bottom).toBe(height);
        // The list is not cut off above the keyboard: it scrolls to the bottom of the sheet
        expect(body.getBoundingClientRect().bottom).toBe(height);
        expect(getComputedStyle(body).paddingBottom).toBe(`${keyboard}px`);
        expect(getComputedStyle(body).scrollPaddingBottom).toBe(`${keyboard}px`);

        body.scrollTop = body.scrollHeight;
        expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(height - keyboard);
    });

    test('pads the bottom safe area at the end of the list without a keyboard', () => {
        const height = window.innerHeight;
        const { surface, body, last } = renderInSheet({ height, top: 0, bottom: 0 });

        expect(surface.getBoundingClientRect().bottom).toBe(height);
        expect(body.getBoundingClientRect().bottom).toBe(height);
        expect(getComputedStyle(body).paddingBottom).toBe('34px');
        expect(getComputedStyle(body).scrollPaddingBottom).toBe('34px');

        body.scrollTop = body.scrollHeight;
        expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(height - 34);
    });

    test('scrolls what gets the focus above the items to above the keyboard', async () => {
        const height = window.innerHeight;
        const keyboard = 300;
        const screen = render(defineComponent({
            setup: () => () => h(STBottomSheet, { label: 'Filters', viewport: { height, top: 0, bottom: keyboard } }, {
                default: () => h(STMenu, { title: 'Filtergroep' }, {
                    'list-prefix': () => [
                        ...Array.from({ length: 60 }, (_, index) => h('p', { key: index, style: 'height: 30px; margin: 0' }, `Voorwaarde ${index}`)),
                        h('button', { type: 'button' }, 'Filter'),
                    ],
                }),
            }),
        }));
        await settle();
        const button = screen.getByRole('button', { name: 'Filter' }).element() as HTMLElement;

        button.focus({ preventScroll: true });
        expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(height - keyboard);
        expect(button.getBoundingClientRect().top).toBeGreaterThan(0);
    });
});

test('actions below the list stay visible while the list scrolls, instead of the submit button', () => {
    const screen = render(() => h('div', { style: 'height: 200px' }, h(STMenu, { label: 'Iconen', submitLabel: 'Toepassen' }, {
        default: () => Array.from({ length: 30 }, (_, index) => h(STMenuItem, { key: index, label: 'Icoon ' + index })),
        footer: () => h('button', {}, 'Reset'),
    })));
    const menu = screen.container.querySelector('.st-menu')!;
    const body = menu.querySelector('.body')!;
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    expect(screen.getByRole('button', { name: 'Reset' }).element().getBoundingClientRect().bottom).toBeLessThanOrEqual(menu.getBoundingClientRect().bottom);
    expect(screen.getByRole('button', { name: 'Toepassen' }).query()).toBeNull();
});
