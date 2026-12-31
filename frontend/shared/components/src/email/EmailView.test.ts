import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import type { EmailPreview } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { EmailContent } from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { afterEach, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { createDraft, createEmailViewGlobal, NO_RECIPIENTS_WARNING } from '../../tests/helpers/emailSendTestSetup';
import { CenteredMessage } from '../overlays/CenteredMessage';
import type { ContextMenu, ContextMenuItem } from '../overlays/ContextMenu';
import { ModalStackEventBus } from '../overlays/ModalStackEventBus';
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

/** Chooses the automatic translation in the language menu. */
async function startTranslation() {
    const owner = {};
    const presented = new Promise<ContextMenuItem[]>((resolve) => {
        ModalStackEventBus.addListener(owner, 'present', (options) => {
            const component = ('components' in options ? options.components[0] : options) as ComponentWithProperties;
            resolve((component.properties.menu as ContextMenu).items.flat());
            return Promise.resolve();
        });
    });
    document.querySelector<HTMLButtonElement>('button:has(> .icon.translate), button.icon.translate')!.click();
    try {
        await (await presented).find(item => item.icon === 'wand')!.action!();
    } finally {
        ModalStackEventBus.removeListener(owner);
    }
}

const listenerOwner = {};
afterEach(() => {
    CenteredMessage.removeListener(listenerOwner);
});

let descriptions: string[] = [];

/** Answers the confirmations in order with the given button types. */
function answer(...types: ('destructive' | 'secundary')[]) {
    const titles: string[] = [];
    descriptions = [];
    CenteredMessage.addListener(listenerOwner, (message) => {
        titles.push(message.title);
        descriptions.push(message.description);
        const type = types[titles.length - 1];
        void message.buttons.find(button => button.type === type)?.action?.();
    });
    return titles;
}

async function sendMessage({ type, text = 'Inhoud', isPlatformAdmin = true, sendAsEmail = true, translations = new Map() }: { type?: EmailRecipientFilterType; text?: string; isPlatformAdmin?: boolean; sendAsEmail?: boolean; translations?: Map<Language, EmailContent> } = {}) {
    const email = createDraft({ emailRecipientsCount: 3, type, sendAsEmail });
    if (translations.size) {
        email.language = Language.Dutch;
        email.translations = translations;
    }
    email.json = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
    const global = createEmailViewGlobal(email);
    global.provide.$context.auth.hasPlatformFullAccess = () => isPlatformAdmin;
    render(EmailView, { props: { recipientFilterOptions: [], editEmail: email }, global });
    await expect.poll(() => document.querySelector('.ProseMirror')?.textContent).toContain('Inhoud');
    document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    return global.provide;
}

const sendRequests = (provide: Awaited<ReturnType<typeof sendMessage>>) => provide.$context.authenticatedServer.request.mock.calls.map(([options]) => options).filter(options => options.body?.status);
const warning = 'Versturen zonder uitschrijfknop?';

test('sends the message when a platform admin ignores the missing unsubscribe button', async () => {
    const titles = answer('destructive', 'destructive');
    const provide = await sendMessage();

    await expect.poll(() => provide.reactive_navigation_pop.mock.calls.length).toBe(1);
    expect(titles).toHaveLength(2);
    expect(titles[0]).toBe(warning);
    expect(sendRequests(provide).map(options => options.query)).toEqual([{ allowMissingUnsubscribeButton: true }]);
});

test('warns a platform admin in the editor, before the send settings open', async () => {
    const titles = answer('destructive');
    const provide = await sendMessage({ type: EmailRecipientFilterType.Members });

    await expect.poll(() => provide.reactive_navigation_show.mock.calls.length).toBe(1);
    expect(titles).toEqual([warning]);
});

test('stays in the editor when a platform admin cancels because of the missing unsubscribe button', async () => {
    const titles = answer('secundary', 'secundary');
    const provide = await sendMessage({ type: EmailRecipientFilterType.Members });

    await expect.poll(() => titles).toEqual([warning]);
    // Sending again is possible: the view is no longer busy
    document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await expect.poll(() => titles).toEqual([warning, warning]);
    expect(provide.reactive_navigation_show).not.toHaveBeenCalled();
    expect(sendRequests(provide)).toHaveLength(0);
});

test('names the translation that misses the unsubscribe button', async () => {
    const titles = answer('secundary');
    await sendMessage({
        text: 'Inhoud {{unsubscribeUrl}}',
        translations: new Map([[Language.French, EmailContent.create({ subject: 'Infos', html: '<p>Bonjour</p>', text: 'Bonjour' })]]),
    });

    await expect.poll(() => titles).toEqual([warning]);
    expect(descriptions[0]).toContain('De knop ontbreekt in: Frans.');
});

test('asks only once after a double click', async () => {
    const titles = answer();
    await sendMessage();
    document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

    await expect.poll(() => titles).toEqual([warning]);
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(titles).toEqual([warning]);
});

test.each([
    ['the message has an unsubscribe link', { text: 'Inhoud {{unsubscribeUrl}}' }],
    ['the user is not a platform admin', { isPlatformAdmin: false }],
    ['the message is only published in the member portal', { sendAsEmail: false }],
])('does not warn about the unsubscribe button when %s', async (_, options) => {
    const titles = answer('destructive');
    const provide = await sendMessage(options);

    await expect.poll(() => provide.reactive_navigation_pop.mock.calls.length).toBe(1);
    expect(titles).toHaveLength(1);
    expect(titles).not.toContain(warning);
    expect(sendRequests(provide).map(options => options.query)).toEqual([undefined]);
});

test('waits with sending until the translations are made', async () => {
    TestUtils.setEnvironment('locales', { BE: [Language.Dutch, Language.French] });
    const email = createDraft({ emailRecipientsCount: 3 });
    email.language = Language.Dutch;
    email.json = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Inhoud' }] }] };
    const global = createEmailViewGlobal(email);
    global.provide.$context.auth.hasPlatformFullAccess = () => true;
    let fail = (_: Error) => {};
    const request = global.provide.$context.authenticatedServer.request;
    request.mockImplementation((options: { path: string }) => options.path === '/translate' ? new Promise((_, reject) => fail = reject) : Promise.resolve({ data: email }));
    const titles = answer();
    render(EmailView, { props: { recipientFilterOptions: [], editEmail: email, supportsTranslations: true }, global });
    await expect.poll(() => document.querySelector('.ProseMirror')?.textContent).toContain('Inhoud');

    const submit = () => document.querySelector('form.editor-view')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await startTranslation();
    await expect.poll(() => request.mock.calls.some(([options]) => options.path === '/translate')).toBe(true);
    submit();
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(titles).toEqual([]);

    fail(new Error('Failed'));
    await new Promise(resolve => setTimeout(resolve, 50));
    submit();
    await expect.poll(() => titles).toEqual([warning]);
});

test('does not switch or translate languages while the email is being sent', async () => {
    TestUtils.setEnvironment('locales', { BE: [Language.Dutch, Language.French] });
    const translations = new Map([[Language.French, EmailContent.create({ subject: 'Sujet', json: { type: 'doc' } })]]);
    let cancel = () => {};
    CenteredMessage.addListener(listenerOwner, (message) => {
        cancel = () => void message.buttons.find(button => button.type === 'secundary')?.action?.();
    });
    const isDisabled = () => document.querySelector<HTMLButtonElement>('.icon.translate')!.closest('button')!.disabled;
    await sendMessage({ translations });

    await expect.poll(isDisabled).toBe(true);
    await expect.poll(() => {
        cancel();
        return isDisabled();
    }).toBe(false);
});
