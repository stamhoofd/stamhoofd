import '@stamhoofd/scss/main.scss';
import type { ViewAction } from '@stamhoofd/ui/actions/viewAction';
import { expect, onTestFinished, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import type { Ref, VNode } from 'vue';
import { h, nextTick, ref } from 'vue';
import SaveView from './SaveView.vue';

/** A form with one field. The save button is disabled until the value is changed. */
function renderForm(field: (value: Ref<string>) => VNode, props: { backgroundPhoto?: string } = {}) {
    const value = ref('old');
    const saved = vi.fn();
    render(() => h(SaveView, {
        title: 'Bewerken',
        disabled: value.value === 'old',
        onSave: () => saved(value.value),
        ...props,
    }, { default: () => field(value) }), {
        global: {
            provide: {
                reactive_navigation_pop: vi.fn(),
                reactive_navigation_dismiss: vi.fn(),
            },
            config: {
                globalProperties: { $t: (key: string) => key, $isMobile: false, $isPhone: false, $isIOS: false, $isAndroid: false } as any,
            },
            directives: { tooltip: {} },
        },
    });
    return { saved };
}

test('the save shortcut saves the value that a field sets when it loses focus', async () => {
    const { saved } = renderForm(value => h('input', {
        id: 'field',
        onChange: (event: Event) => {
            value.value = (event.target as HTMLInputElement).value;
        },
    }));

    document.querySelector<HTMLElement>('#field')!.focus();
    await userEvent.keyboard('new{Control>}s{/Control}');
    await vi.waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith('new'));
});

test('the save shortcut waits for a field that sets its value a tick after it loses focus, like a date', async () => {
    const { saved } = renderForm(value => h('input', {
        id: 'field',
        onFocusout: async (event: Event) => {
            const text = (event.target as HTMLInputElement).value;
            await nextTick();
            value.value = text;
        },
    }));

    document.querySelector<HTMLElement>('#field')!.focus();
    await userEvent.keyboard('new{Control>}s{/Control}');
    await vi.waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith('new'));
});

test('the save shortcut does nothing without changes, and saves with the focus still in a text editor', async () => {
    const { saved } = renderForm(value => h('div', {
        id: 'field',
        contenteditable: 'true',
        onInput: (event: Event) => {
            value.value = (event.target as HTMLElement).textContent;
        },
    }));
    const editor = document.querySelector<HTMLElement>('#field')!;
    editor.focus();

    await userEvent.keyboard('{Control>}s{/Control}');
    // Longer than the shortcut waits before it saves
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(saved).not.toHaveBeenCalled();

    await userEvent.keyboard('new{Control>}s{/Control}');
    await vi.waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith('new'));
    expect(document.activeElement).toBe(editor);
});

test('a view with a transparent photo in the background is dark, so its white buttons stay readable', () => {
    const transparent = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    renderForm(() => h('p'), { backgroundPhoto: transparent });

    expect(getComputedStyle(document.querySelector('.st-view')!).backgroundColor).toBe('rgb(0, 0, 0)');
});

function renderAction(action: ViewAction, options: { phone?: boolean; canPop?: boolean } = {}) {
    const phone = options.phone ?? false;
    const onSave = vi.fn();
    const screen = render(SaveView, {
        props: { action, onSave },
        global: {
            provide: { reactive_navigation_pop: vi.fn(), reactive_navigation_dismiss: vi.fn(), reactive_navigation_can_dismiss: ref(true), reactive_navigation_can_pop: ref(options.canPop ?? false) },
            config: {
                globalProperties: { $t: (key: string) => key, $isMobile: phone, $isPhone: phone, $isIOS: phone, $isAndroid: false } as any,
            },
            directives: { tooltip: {} },
        },
    });
    return { container: screen.container, onSave };
}

test.each([
    { action: { type: 'save' }, bar: '.st-navigation-bar' },
    { action: { type: 'action', text: 'Aanrekenen' }, bar: '.st-navigation-bar' },
    { action: { type: 'next' }, bar: '.st-toolbar' },
    { action: { type: 'finish', text: 'Betalen' }, bar: '.st-toolbar' },
    { action: { type: 'confirm', text: 'Verwijderen', destructive: true }, bar: '.st-toolbar' },
] satisfies { action: ViewAction; bar: string }[])('on a phone, the button for $action.type is only in $bar', ({ action, bar }) => {
    const { container } = renderAction(action, { phone: true });
    const buttons = container.querySelectorAll('[data-testid="save-button"]');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].closest(bar)).not.toBeNull();
});

test('the save shortcut waits for the delay of a confirmation', async () => {
    const { container, onSave } = renderAction({ type: 'confirm', text: 'Verwijderen', destructive: true, delay: 500 });
    await userEvent.keyboard('{Control>}s{/Control}');
    // Longer than the shortcut waits before it saves
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(onSave).not.toHaveBeenCalled();

    await vi.waitFor(() => expect(container.querySelector<HTMLButtonElement>('[data-testid="save-button"]')!.disabled).toBe(false));
    await userEvent.keyboard('{Control>}s{/Control}');
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce());
});

test.each([
    { action: { type: 'destructive', text: 'Terugbetalen' }, buttons: 2 },
    { action: { type: 'confirm', text: 'Verwijderen', destructive: true }, buttons: 2 },
    { action: { type: 'confirm', text: 'Bevestigen' }, buttons: 1 },
    { action: { type: 'action', text: 'Aanrekenen' }, buttons: 1 },
] satisfies { action: ViewAction; buttons: number }[])('the toolbar of $action.type has $buttons button(s), with a cancel button only when destructive', ({ action, buttons }) => {
    expect(renderAction(action).container.querySelectorAll('.st-toolbar button')).toHaveLength(buttons);
});

/** Stands in for a touch screen: a headless browser has a mouse */
function useTouchScreen() {
    const original = window.matchMedia.bind(window);
    const spy = vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
        return query === '(pointer: coarse)' ? original('all') : original(query);
    });
    onTestFinished(() => spy.mockRestore());
}

test.each([
    { action: { type: 'next' }, touch: true, behind: true },
    { action: { type: 'finish', text: 'Betalen' }, touch: true, behind: true },
    { action: { type: 'confirm', text: 'Verwijderen' }, touch: true, behind: false },
    { action: { type: 'next' }, touch: false, behind: false },
] satisfies { action: ViewAction; touch: boolean; behind: boolean }[])('the keyboard covers the button of $action.type (touch screen: $touch): $behind', ({ action, touch, behind }) => {
    if (touch) {
        useTouchScreen();
    }
    const { container } = renderAction(action, { phone: true });
    expect(container.querySelectorAll('.st-toolbar')).toHaveLength(1);
    expect(container.querySelector('main > .st-toolbar.behind-keyboard') !== null).toBe(behind);
});

test.each([
    { action: { type: 'next' }, canPop: false, left: true, right: false },
    { action: { type: 'next' }, canPop: true, left: false, right: false },
    { action: { type: 'confirm', text: 'Verwijderen' }, canPop: false, left: false, right: true },
] satisfies { action: ViewAction; canPop: boolean; left: boolean; right: boolean }[])('on iOS, $action.type with a back button ($canPop) has a close button on the left ($left) or right ($right)', ({ action, canPop, left, right }) => {
    const { container } = renderAction(action, { phone: true, canPop });
    expect(container.querySelector('.st-navigation-bar .left .close') !== null).toBe(left);
    expect(container.querySelector('.st-navigation-bar .right .close') !== null).toBe(right);
});

test('the delete button follows the listener of the view after it is shown', async () => {
    const canDelete = ref(false);
    render(() => h(SaveView, {
        title: 'Bewerken',
        ...(canDelete.value ? { onDelete: () => {} } : {}),
    // Stable, like the content that a template passes: it does not render again on its own
    }, { default: () => [h('p', 'Inhoud')], _: 1 }), {
        global: {
            provide: {
                reactive_navigation_pop: vi.fn(),
                reactive_navigation_dismiss: vi.fn(),
            },
            config: {
                globalProperties: { $t: (key: string) => key, $isMobile: false, $isPhone: false, $isIOS: false, $isAndroid: false } as any,
            },
            directives: { tooltip: {} },
        },
    });
    const deleteButton = () => document.querySelector('.button.icon.trash');
    expect(deleteButton()).toBeNull();

    canDelete.value = true;
    await vi.waitFor(() => expect(deleteButton()).not.toBeNull());

    canDelete.value = false;
    await vi.waitFor(() => expect(deleteButton()).toBeNull());
});

test('a view with several steps goes back to its own previous step', async () => {
    const back = vi.fn();
    const pop = vi.fn();
    const screen = render(() => h(SaveView, { title: 'Stap 2', action: { type: 'next' }, back }, { default: () => null }), {
        global: {
            provide: { reactive_navigation_pop: pop, reactive_navigation_dismiss: vi.fn(), reactive_navigation_can_dismiss: true },
            config: { globalProperties: { $t: (key: string) => key } as any },
            directives: { tooltip: {} },
        },
    });
    await userEvent.click(screen.container.querySelector('.button.navigation')!);
    expect(back).toHaveBeenCalledOnce();
    expect(pop).not.toHaveBeenCalled();
    // Only the first step can be closed
    expect(screen.container.querySelector('[data-testid="close-button"]')).toBeNull();
});
