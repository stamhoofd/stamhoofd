import type { EmailPreview } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { createDraft, createEmailViewGlobal, NO_RECIPIENTS_WARNING } from '../../tests/helpers/emailSendTestSetup';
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
