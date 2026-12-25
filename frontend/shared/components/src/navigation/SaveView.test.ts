import '@stamhoofd/scss/main.scss';
import { expect, test, vi } from 'vitest';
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
