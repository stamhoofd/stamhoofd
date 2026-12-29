import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { computed, defineComponent, h, KeepAlive, ref, useTemplateRef } from 'vue';
import { useDescriptionLimit } from './useDescriptionLimit';

// A description is never smaller than a quarter of this: 200px
const pageHeight = 800;

beforeEach(async () => {
    await page.viewport(400, pageHeight);
});

afterEach(async () => {
    await page.viewport(414, 896);
});

/**
 * A scroll area of 600px with a description and a form below it
 */
function createForm(options: { description: number; form: number; hasForm?: boolean; spaceBelow?: number }) {
    const formHeight = ref(options.form);
    const visible = ref(true);
    const state: { limit: number | null; expand: () => void } = { limit: null, expand: () => {} };

    const Form = defineComponent({
        setup() {
            const content = useTemplateRef<HTMLElement>('content');
            const description = useTemplateRef<HTMLElement>('description');
            const { limit, expand } = useDescriptionLimit({
                description,
                content,
                hasForm: computed(() => options.hasForm ?? true),
                embedded: () => true,
            });
            state.expand = expand;
            return () => {
                state.limit = limit.value;
                return h('div', { ref: 'content', class: 'content', style: { scrollMarginBottom: `${options.spaceBelow ?? 0}px` } }, [
                    h('div', { ref: 'description', style: { overflow: 'hidden', maxHeight: limit.value === null ? undefined : `${limit.value}px` } }, [
                        h('div', { style: { height: `${options.description}px` } }),
                    ]),
                    h('div', { class: 'form', style: { height: `${formHeight.value}px` } }),
                ]);
            };
        },
    });

    return {
        state,
        formHeight,
        visible,
        mount: () => render(defineComponent({
            setup: () => () => h('div', { class: 'scroll-area', style: { height: '600px', overflowY: 'auto' } }, [h(KeepAlive, () => visible.value ? h(Form) : h('p'))]),
        })),
    };
}

async function settle() {
    await new Promise(resolve => setTimeout(resolve, 100));
}

test('limits the description to the height that is left by the form', async () => {
    const { state, mount } = createForm({ description: 1000, form: 250 });
    mount();
    // One pixel less than what is left, because of rounding
    await vi.waitFor(() => expect(state.limit).toBe(349));
    const area = document.querySelector('.scroll-area')!;
    expect(area.scrollHeight).toBe(area.clientHeight);
});

test('keeps space below the form', async () => {
    const { state, mount } = createForm({ description: 1000, form: 250, spaceBelow: 49 });
    mount();
    await vi.waitFor(() => expect(state.limit).toBe(300));
});

test.each([
    // 600 - 399 - 1 = 200
    { form: 399, limit: 200 },
    { form: 400, limit: null },
])('shows the whole description when less than a quarter of the window is left (form of $form px)', async ({ form, limit }) => {
    const { state, mount } = createForm({ description: 1000, form });
    mount();
    await settle();
    expect(state.limit).toBe(limit);
});

test('shows the whole description when everything fits or when there is no form', async () => {
    const fits = createForm({ description: 300, form: 250 });
    const screen = fits.mount();
    await settle();
    expect(fits.state.limit).toBeNull();
    await screen.unmount();

    const withoutForm = createForm({ description: 1000, form: 50, hasForm: false });
    withoutForm.mount();
    await settle();
    expect(withoutForm.state.limit).toBeNull();
});

test('follows the size of the form, but no longer shows or hides the description once the form is used', async () => {
    const { state, formHeight, mount } = createForm({ description: 1000, form: 250 });
    mount();
    await vi.waitFor(() => expect(state.limit).toBe(349));

    document.querySelector('.form')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    formHeight.value = 300;
    await vi.waitFor(() => expect(state.limit).toBe(299));
    // Too little is left: it stays at the minimum
    formHeight.value = 500;
    await vi.waitFor(() => expect(state.limit).toBe(200));
});

test('does not limit the whole description once the form is used', async () => {
    const { state, formHeight, mount } = createForm({ description: 1000, form: 500 });
    mount();
    await settle();
    expect(state.limit).toBeNull();

    document.querySelector('.form')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    formHeight.value = 200;
    await settle();
    expect(state.limit).toBeNull();
});

test('ignores the pixel that is added to a scroll area during a touch', async () => {
    const { state, formHeight, mount } = createForm({ description: 1000, form: 250 });
    mount();
    await vi.waitFor(() => expect(state.limit).toBe(349));
    document.querySelector('.form')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    formHeight.value = 251;
    await settle();
    expect(state.limit).toBe(349);
});

test('stays expanded', async () => {
    const { state, formHeight, mount } = createForm({ description: 1000, form: 250 });
    mount();
    await vi.waitFor(() => expect(state.limit).toBe(349));
    state.expand();
    formHeight.value = 200;
    await settle();
    expect(state.limit).toBeNull();
});

test('measures again when the view is shown after it changed while it was hidden', async () => {
    const { state, formHeight, visible, mount } = createForm({ description: 1000, form: 250 });
    mount();
    await vi.waitFor(() => expect(state.limit).toBe(349));

    visible.value = false;
    await settle();
    formHeight.value = 300;
    await settle();
    visible.value = true;
    await vi.waitFor(() => expect(state.limit).toBe(299));
    // Still follows the form
    formHeight.value = 350;
    await vi.waitFor(() => expect(state.limit).toBe(249));
});
