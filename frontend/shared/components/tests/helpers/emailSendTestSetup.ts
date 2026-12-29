import { EmailPreview, EmailRecipientFilter, EmailRecipientSubfilter, EmailStatus, Organization, OrganizationEmail, OrganizationPrivateMetaData, Platform } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { Formatter } from '@stamhoofd/utility';
import { vi } from 'vitest';
import STErrorsDefault from '../../src/errors/STErrorsDefault.vue';
import Checkbox from '../../src/inputs/Checkbox.vue';
import STList from '../../src/layout/STList.vue';
import STListItem from '../../src/layout/STListItem.vue';
import SaveView from '../../src/navigation/SaveView.vue';
import STNavigationBar from '../../src/navigation/STNavigationBar.vue';
import STToolbar from '../../src/navigation/STToolbar.vue';

export const NO_RECIPIENTS_WARNING = 'Geen enkele ontvanger heeft een e-mailadres.';

export function createDraft({ emailRecipientsCount, type = EmailRecipientFilterType.Orders, sendAsEmail = true }: { emailRecipientsCount: number | null; type?: EmailRecipientFilterType; sendAsEmail?: boolean }) {
    return EmailPreview.create({
        subject: 'Praktische info',
        status: EmailStatus.Draft,
        recipientFilter: EmailRecipientFilter.create({
            filters: [EmailRecipientSubfilter.create({ type })],
        }),
        sendAsEmail,
        showInMemberPortal: true,
        emailRecipientsCount,
    });
}

export function createEmailViewGlobal(email: EmailPreview) {
    const sender = OrganizationEmail.create({ name: 'Secretariaat', email: 'secretariaat@demo-vereniging.test', default: true });
    const organization = Organization.create({
        name: 'Demo vereniging',
        privateMeta: OrganizationPrivateMetaData.create({ emails: [sender] }),
    });

    return {
        provide: {
            $context: {
                organization,
                platform: Platform.create({}),
                auth: { hasFullAccess: () => true, hasResourceAccessRight: () => true, hasPlatformFullAccess: () => false, canManageEmailTemplates: () => false },
                authenticatedServer: { request: vi.fn().mockResolvedValue({ data: email }) },
            },
            reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
            reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
            reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
            reactive_navigation_show: vi.fn().mockResolvedValue(undefined),
        },
        config: {
            globalProperties: {
                $t: (globalThis as any).$t,
                STAMHOOFD: (globalThis as any).STAMHOOFD,
                $isMobile: false,
                $isPhone: false,
                formatInteger: (value: number) => Formatter.integer(value),
            } as any,
        },
        // The views use globals that the app registers in VueGlobalHelper
        components: { STErrorsDefault, STList, STListItem, STNavigationBar, STToolbar, SaveView, Checkbox },
        directives: {
            autofocus: {},
            tooltip: {},
            color: {},
        },
    };
}
