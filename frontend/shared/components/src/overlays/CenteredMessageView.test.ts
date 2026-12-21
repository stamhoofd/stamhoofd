import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import Checkbox from '../inputs/Checkbox.vue';
import { CenteredMessage, CenteredMessageButton } from './CenteredMessage';
import CenteredMessageView from './CenteredMessageView.vue';

test('a link button only works after accepting the checkbox', async () => {
    const action = vi.fn().mockResolvedValue(undefined);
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
});
