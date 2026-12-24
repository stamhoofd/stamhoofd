import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { createDraft, createEmailViewGlobal, NO_RECIPIENTS_WARNING } from '../../tests/helpers/emailSendTestSetup';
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
