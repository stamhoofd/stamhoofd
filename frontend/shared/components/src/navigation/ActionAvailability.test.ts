import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { defineComponent, h, KeepAlive, nextTick } from 'vue';
import Checkbox from '../inputs/Checkbox.vue';
import { CenteredMessage, CenteredMessageButton } from '../overlays/CenteredMessage';
import CenteredMessageView from '../overlays/CenteredMessageView.vue';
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

function renderMessage(button: CenteredMessageButton) {
    const message = new CenteredMessage('Bevestigen');
    message.addButton(button);
    if (button.requireAcceptCheckbox) {
        message.addCheckbox({ text: 'Akkoord' });
    }
    const pop = vi.fn();
    const wrapper = mount({
        render: () => h(KeepAlive, () => h(CenteredMessageView, { centeredMessage: message })),
    }, {
        attachTo: document.body,
        global: { components: { Checkbox }, mocks: { $t }, provide: { reactive_navigation_pop: pop } },
    });
    return { wrapper, pop };
}

test('Enter and Escape respect a delayed message action', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(10000);
    const action = vi.fn().mockResolvedValue(undefined);
    const button = new CenteredMessageButton('Sluiten', { type: 'secundary', action });
    button.availableAt = 12000;
    const { wrapper, pop } = renderMessage(button);
    const element = wrapper.get<HTMLButtonElement>('[data-testid="centered-message-button"]').element;
    expect(element.disabled).toBe(true);
    keydown('Enter');
    keydown('Escape');
    await flushPromises();
    expect(action).not.toHaveBeenCalled();
    expect(pop).not.toHaveBeenCalled();
    now.mockReturnValue(12000);
    await expect.poll(() => element.disabled).toBe(false);
    keydown('Escape');
    await flushPromises();
    expect(action).toHaveBeenCalledOnce();
    expect(pop).toHaveBeenCalledOnce();
});

test('Enter cannot skip the confirmation checkbox', async () => {
    const action = vi.fn().mockResolvedValue(undefined);
    const button = new CenteredMessageButton('Bevestigen', { action, requireAcceptCheckbox: true });
    const { wrapper } = renderMessage(button);
    keydown('Enter');
    await nextTick();
    expect(action).not.toHaveBeenCalled();
    wrapper.getComponent(Checkbox).vm.$emit('update:modelValue', true);
    await nextTick();
    await wrapper.get('[data-testid="centered-message-button"]').trigger('click');
    expect(action).toHaveBeenCalledOnce();
});
