import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { h, KeepAlive, nextTick } from 'vue';
import Checkbox from '../inputs/Checkbox.vue';
import { CenteredMessage, CenteredMessageButton } from './CenteredMessage';
import CenteredMessageView from './CenteredMessageView.vue';

enableAutoUnmount(afterEach);
afterEach(() => {
    vi.restoreAllMocks();
});

test('a link button only works after accepting the checkbox', async () => {
    const action = vi.fn().mockResolvedValue(undefined);
    onTestFinished(() => history.replaceState(null, '', window.location.pathname));
    const message = new CenteredMessage('Title');
    message.checkbox = { text: 'Accept' };
    message.buttons = [new CenteredMessageButton('Open', { href: '#centered-message-link', action, requireAcceptCheckbox: true })];

    const result = render(CenteredMessageView, {
        props: { centeredMessage: message },
        global: {
            provide: { reactive_navigation_pop: vi.fn().mockResolvedValue(undefined) },
            components: { Checkbox },
        },
    });
    const link = result.getByTestId('centered-message-button');

    await expect.element(link).toHaveClass('disabled');
    await expect.element(link).toHaveAttribute('aria-disabled', 'true');
    await expect.element(link).not.toHaveAttribute('href');
    (link.element() as HTMLAnchorElement).click();
    expect(action).not.toHaveBeenCalled();
    expect(window.location.hash).not.toBe('#centered-message-link');

    await userEvent.click(result.getByText('Accept'));
    await expect.element(link).not.toHaveClass('disabled');
    await expect.element(link).toHaveAttribute('href', '#centered-message-link');
    await userEvent.click(link);
    expect(action).toHaveBeenCalledOnce();
    // Closing the message must not take the href away before the browser follows the link
    await expect.poll(() => window.location.hash).toBe('#centered-message-link');
});

function keydown(key: string) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true }));
}

function renderMessage(button: CenteredMessageButton) {
    const message = new CenteredMessage('Bevestigen');
    message.addButton(button);
    if (button.requireAcceptCheckbox) {
        message.addCheckbox({ text: 'Akkoord' });
    }
    return mountMessage(message);
}

function mountMessage(message: CenteredMessage) {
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

test('accepting the checkbox during a delay keeps the action disabled until the delay has passed', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(10000);
    const action = vi.fn().mockResolvedValue(undefined);
    const button = new CenteredMessageButton('Bevestigen', { action, requireAcceptCheckbox: true });
    button.availableAt = 12000;
    const { wrapper } = renderMessage(button);
    // The button is mounted again when its outline appears
    const element = () => wrapper.get<HTMLButtonElement>('[data-testid="centered-message-button"]').element;

    wrapper.getComponent(Checkbox).vm.$emit('update:modelValue', true);
    await nextTick();
    expect(element().disabled).toBe(true);
    element().click();
    keydown('Enter');
    await flushPromises();
    expect(action).not.toHaveBeenCalled();

    now.mockReturnValue(12000);
    await expect.poll(() => element().disabled).toBe(false);
    element().click();
    await flushPromises();
    expect(action).toHaveBeenCalledOnce();
});

test('show() keeps a button with an availabilityDelay disabled for the delay and the opening animation', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(10000);
    const owner = {};
    let message!: CenteredMessage;
    CenteredMessage.addListener(owner, (shown) => {
        message = shown;
    });
    onTestFinished(() => CenteredMessage.removeListener(owner));
    const answer = CenteredMessage.show({
        title: 'Verwijderen?',
        buttons: [{ text: 'Verwijderen', value: true, type: 'destructive', availabilityDelay: 2000 }],
    });
    const { wrapper, pop } = mountMessage(message);
    const element = wrapper.get<HTMLButtonElement>('[data-testid="centered-message-button"]').element;

    now.mockReturnValue(12299);
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(element.disabled).toBe(true);
    keydown('Enter');
    await flushPromises();
    expect(pop).not.toHaveBeenCalled();

    now.mockReturnValue(12300);
    await expect.poll(() => element.disabled).toBe(false);
    element.click();
    await expect(answer).resolves.toBe(true);
});
