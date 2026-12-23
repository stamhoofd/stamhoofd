import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import SaveView from './SaveView.vue';

enableAutoUnmount(afterEach);
afterEach(() => {
    vi.restoreAllMocks();
});

function keydown(key: string, modifiers: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true, ...modifiers });
    document.dispatchEvent(event);
    return event.defaultPrevented;
}

function renderSave(mobile = false) {
    const toolbar = defineComponent({ setup: (_, { slots }) => () => h('div', slots.right?.()) });
    return mount(SaveView, {
        attachTo: document.body,
        props: { availabilityDelay: 2000, saveText: 'Opslaan', saveIconMobile: 'success' },
        global: {
            mocks: { $t, $isMobile: mobile, $isPhone: mobile, $isIOS: false, $isAndroid: false },
            directives: { tooltip: {} },
            stubs: {
                STNavigationBar: toolbar,
                STToolbar: toolbar,
            },
        },
    });
}

test.each([true, false])('guards all save paths until the same deadline (mobile: %s)', async (mobile) => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(10000);
    const wrapper = renderSave(mobile);
    const button = wrapper.get<HTMLButtonElement>('[data-testid="save-button"]').element;
    expect(button.disabled).toBe(true);
    button.click();
    expect(keydown('s', { ctrlKey: true })).toBe(true);
    expect(keydown('s', { metaKey: true })).toBe(true);
    await wrapper.get('form').trigger('submit');
    expect(wrapper.emitted('save')).toBeUndefined();

    now.mockReturnValue(12000);
    await expect.poll(() => button.disabled).toBe(false);
    button.click();
    keydown('s', { ctrlKey: true });
    keydown('s', { metaKey: true });
    expect(wrapper.emitted('save')).toHaveLength(3);
    await wrapper.setProps({ loading: true });
    keydown('s', { ctrlKey: true });
    await wrapper.get('form').trigger('submit');
    expect(wrapper.emitted('save')).toHaveLength(3);
});

test('a parent can extend a deadline and keep a disabled form blocked after it expires', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(10000);
    const wrapper = renderSave();
    await wrapper.setProps({ availableAt: 14000, saveBadge: 3, saveIconRight: 'arrow-right' });
    now.mockReturnValue(12500);
    keydown('s', { ctrlKey: true });
    expect(wrapper.emitted('save')).toBeUndefined();
    await wrapper.setProps({ disabled: true });
    now.mockReturnValue(14000);
    keydown('s', { metaKey: true });
    await wrapper.get('form').trigger('submit');
    expect(wrapper.emitted('save')).toBeUndefined();
    await wrapper.setProps({ disabled: false });
    keydown('s', { ctrlKey: true });
    expect(wrapper.emitted('save')).toHaveLength(1);
    expect(wrapper.get('[data-testid="save-button"] .bubble').text()).toBe('3');
});

test('saves with Caps Lock on and ignores a keydown without a key', async () => {
    const wrapper = renderSave();
    await wrapper.setProps({ availabilityDelay: undefined });
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => {
        errors.push(event.error);
        event.preventDefault();
    };
    window.addEventListener('error', onError);

    // What the autofill of Chrome sends
    document.dispatchEvent(new Event('keydown'));
    window.removeEventListener('error', onError);
    expect(errors).toEqual([]);
    expect(wrapper.emitted('save')).toBeUndefined();

    expect(keydown('S', { ctrlKey: true })).toBe(true);
    expect(wrapper.emitted('save')).toHaveLength(1);
});
