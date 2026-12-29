import { SimpleError } from '@stamhoofd/common-errors';
import { EmailStatus } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { createDraft, createEmailViewGlobal, NO_RECIPIENTS_WARNING } from '../../tests/helpers/emailSendTestSetup';
import { CenteredMessage } from '../overlays/CenteredMessage';
import EmailSendSettingsView from './EmailSendSettingsView.vue';

test('warns when none of the recipients has an email address, until the message is not sent as email', async () => {
    const email = createDraft({ emailRecipientsCount: 0, type: EmailRecipientFilterType.Members });
    const screen = render(EmailSendSettingsView, {
        props: { editEmail: email, willSend: true },
        global: createEmailViewGlobal(email),
    });
    const warning = screen.getByText(NO_RECIPIENTS_WARNING);
    await expect.element(warning).toBeVisible();

    // The checkbox itself is hidden behind its styled version
    screen.container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[1].click();
    await expect.poll(() => warning.query()).toBeNull();
});

describe('sending without an unsubscribe button', () => {
    const listenerOwner = {};

    afterEach(() => {
        CenteredMessage.removeListener(listenerOwner);
    });

    /** Clicks the given button types (in order) in the confirmations that are shown. */
    function answer(...types: ('destructive' | 'secundary')[]) {
        const messages: CenteredMessage[] = [];
        CenteredMessage.addListener(listenerOwner, (message) => {
            messages.push(message);
            const type = types[messages.length - 1];
            void message.buttons.find(button => button.type === type)?.action?.();
        });
        return messages;
    }

    function renderView({ isPlatformAdmin }: { isPlatformAdmin: boolean }) {
        const email = createDraft({ emailRecipientsCount: 5, type: EmailRecipientFilterType.Members });
        const global = createEmailViewGlobal(email);
        global.provide.$context.auth.hasPlatformFullAccess = () => isPlatformAdmin;
        const request = global.provide.$context.authenticatedServer.request;
        request.mockReset();
        request.mockRejectedValueOnce(new SimpleError({ code: 'missing_unsubscribe_button', message: 'Missing unsubscribe button', human: 'Uitschrijfknop ontbreekt' }));
        request.mockResolvedValue({ data: email });
        const screen = render(EmailSendSettingsView, { props: { editEmail: email, willSend: true }, global });
        return { screen, request, dismiss: global.provide.reactive_navigation_dismiss };
    }

    async function clickSend(screen: ReturnType<typeof renderView>['screen']) {
        await vi.waitFor(() => expect(screen.container.querySelector('button.primary, button[type="submit"]')).not.toBeNull());
        screen.container.querySelector<HTMLButtonElement>('button.primary, button[type="submit"]')!.click();
    }

    test('a platform admin can ignore the warning', async () => {
        const messages = answer('destructive', 'destructive');
        const { screen, request, dismiss } = renderView({ isPlatformAdmin: true });
        await clickSend(screen);

        await expect.poll(() => dismiss.mock.calls.length).toBe(1);
        expect(messages[1].title).toBe('Versturen zonder uitschrijfknop?');
        expect(request).toHaveBeenCalledTimes(2);
        expect(request.mock.calls[0][0].query).toBeUndefined();
        expect(request.mock.calls[1][0].query).toEqual({ allowMissingUnsubscribeButton: true });
    });

    test('cancelling the warning does not send the email', async () => {
        const messages = answer('destructive', 'secundary');
        const { screen, request, dismiss } = renderView({ isPlatformAdmin: true });
        await clickSend(screen);

        await expect.poll(() => messages.length).toBe(2);
        await new Promise(resolve => setTimeout(resolve, 100));
        expect(request).toHaveBeenCalledTimes(1);
        expect(dismiss).not.toHaveBeenCalled();
    });

    test('other admins get the error', async () => {
        const messages = answer('destructive');
        const { screen, request, dismiss } = renderView({ isPlatformAdmin: false });
        await clickSend(screen);

        await expect.element(screen.getByText('Uitschrijfknop ontbreekt')).toBeVisible();
        expect(messages).toHaveLength(1);
        expect(request).toHaveBeenCalledTimes(1);
        expect(dismiss).not.toHaveBeenCalled();
    });

    test('does not warn again when the choice was already made in the editor', async () => {
        const messages = answer('destructive');
        const email = createDraft({ emailRecipientsCount: 5, type: EmailRecipientFilterType.Members });
        const global = createEmailViewGlobal(email);
        const request = global.provide.$context.authenticatedServer.request;
        const screen = render(EmailSendSettingsView, { props: { editEmail: email, willSend: true, allowMissingUnsubscribeButton: true }, global });
        await clickSend(screen);

        await expect.poll(() => global.provide.reactive_navigation_dismiss.mock.calls.length).toBe(1);
        expect(messages).toHaveLength(1);
        expect(request.mock.calls[0][0].query).toEqual({ allowMissingUnsubscribeButton: true });
    });

    test('changing the settings of a sent message does not send it again', async () => {
        const email = createDraft({ emailRecipientsCount: 5, type: EmailRecipientFilterType.Members });
        email.status = EmailStatus.Sent;
        const global = createEmailViewGlobal(email);
        const request = global.provide.$context.authenticatedServer.request;
        const screen = render(EmailSendSettingsView, { props: { editEmail: email, willSend: false }, global });
        await clickSend(screen);

        await expect.poll(() => global.provide.reactive_navigation_dismiss.mock.calls.length).toBe(1);
        expect(request).toHaveBeenCalledTimes(1);
        expect(request.mock.calls[0][0].body.status).toBeUndefined();
    });
});
