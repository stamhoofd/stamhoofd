import { SimpleError } from '@stamhoofd/common-errors';
import type { EmailPreview } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { createDraft, createEmailViewGlobal, NO_RECIPIENTS_WARNING } from '../../tests/helpers/emailSendTestSetup';
import { CenteredMessage } from '../overlays/CenteredMessage';
import EmailView from './EmailView.vue';

async function renderComposer(email: EmailPreview) {
    const screen = render(EmailView, {
        props: { recipientFilterOptions: [], editEmail: email },
        global: createEmailViewGlobal(email),
    });

    await expect.poll(() => document.querySelector('button[type="submit"]')).not.toBeNull();
    return screen;
}

test('warns when none of the recipients has an email address', async () => {
    const screen = await renderComposer(createDraft({ emailRecipientsCount: 0 }));
    await expect.element(screen.getByText(NO_RECIPIENTS_WARNING)).toBeVisible();
});

test.each([
    ['there are recipients', { emailRecipientsCount: 3 }],
    ['the recipients are not counted yet', { emailRecipientsCount: null }],
    ['the message is only published in the member portal', { emailRecipientsCount: 0, sendAsEmail: false }],
])('does not warn when %s', async (_, options) => {
    const screen = await renderComposer(createDraft(options));
    expect(screen.getByText(NO_RECIPIENTS_WARNING).query()).toBeNull();
});

const listenerOwner = {};
afterEach(() => {
    CenteredMessage.removeListener(listenerOwner);
});

test.each([
    ['sends the message when a platform admin ignores the missing unsubscribe button', 'destructive', true],
    ['keeps the message open when a platform admin cancels because of the missing unsubscribe button', 'secundary', false],
] as const)('%s', async (_, answer, isSent) => {
    const email = createDraft({ emailRecipientsCount: 3 });
    const global = createEmailViewGlobal(email);
    global.provide.$context.auth.hasPlatformFullAccess = () => true;
    const queries: unknown[] = [];
    global.provide.$context.authenticatedServer.request.mockImplementation(async (options: { body?: { status?: string }; query?: { allowMissingUnsubscribeButton: boolean } }) => {
        if (options.body?.status) {
            queries.push(options.query);
            if (!options.query) {
                throw new SimpleError({ code: 'missing_unsubscribe_button', message: 'Missing unsubscribe button' });
            }
        }
        return { data: email };
    });

    const titles: string[] = [];
    CenteredMessage.addListener(listenerOwner, (message) => {
        titles.push(message.title);
        const type = titles.length === 1 ? 'destructive' : answer;
        void message.buttons.find(button => button.type === type)?.action?.();
    });

    render(EmailView, { props: { recipientFilterOptions: [], editEmail: email }, global });
    await expect.poll(() => document.querySelector('button[type="submit"]')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

    await expect.poll(() => titles.length).toBe(2);
    expect(titles[1]).toBe('Versturen zonder uitschrijfknop?');

    const pop = global.provide.reactive_navigation_pop;
    if (isSent) {
        await vi.waitFor(() => expect(pop).toHaveBeenCalled());
        expect(queries).toEqual([undefined, { allowMissingUnsubscribeButton: true }]);
    } else {
        // Sending again is possible: the view is no longer busy
        await vi.waitFor(() => {
            document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
            expect(titles.length).toBeGreaterThan(2);
        });
        expect(pop).not.toHaveBeenCalled();
        expect(queries.every(query => query === undefined)).toBe(true);
    }
});
