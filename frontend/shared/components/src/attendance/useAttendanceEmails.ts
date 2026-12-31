import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { createInfoTable } from '#editor/EditorInfoTable.ts';
import { createLinkButton } from '#editor/EditorLinkButton.ts';
import type { RecipientChooseOneOption } from '#email/EmailView.vue';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { getSelectionIdFilter } from '#tables/classes/TableAction.ts';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import type { Event, StamhoofdFilter } from '@stamhoofd/structures';
import { EmailRecipientSubfilter, mergeFilters } from '@stamhoofd/structures';
import type { EventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { Formatter } from '@stamhoofd/utility';
import type { JSONContent } from '@tiptap/core';

/** The members to email, with their parents if they are minors, like other emails to members. */
export function getAttendanceRecipientOptions(attendances: EventAttendance[], extraFilter: StamhoofdFilter | null = null, name = $t('%L8')): RecipientChooseOneOption[] {
    // The administrator only has members in the list that they can access
    const filter = mergeFilters([getSelectionIdFilter(attendances.map(a => a.id)), extraFilter]);
    const option = (id: string, name: string, type: EmailRecipientFilterType, filter: StamhoofdFilter | null) => ({
        id,
        name,
        value: [EmailRecipientSubfilter.create({ type, filter })],
    });

    return [
        {
            type: 'ChooseOne',
            options: [
                option('all', name, EmailRecipientFilterType.Members, filter),
                option('adults', $t('%em'), EmailRecipientFilterType.Members, mergeFilters([filter, { age: { $gt: 17 } }])),
                { id: 'none', name: $t('%el'), value: [] },
            ],
        },
        {
            type: 'ChooseOne',
            options: [
                option('minors', $t('%en'), EmailRecipientFilterType.MemberParents, mergeFilters([filter, { age: { $lt: 18 } }])),
                option('all', $t('%eo'), EmailRecipientFilterType.MemberParents, filter),
                { id: 'none', name: $t('%ep'), value: [] },
            ],
        },
    ];
}

/** Members who did not answer yet. Checked again when the email is sent. */
export function getUnansweredFilter(event: Event): StamhoofdFilter {
    return { $not: { attendances: { $elemMatch: { eventId: event.id, answer: { $neq: null } } } } };
}

export function createInvitationContent(event: Event, link: string, senderName: string): JSONContent {
    const paragraph = (text = ''): JSONContent => text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' };
    const { location } = event.meta;
    const address = location?.address?.toString();
    const place = location?.name || address;
    const isOneDay = Formatter.dateIso(event.startDate) === Formatter.dateIso(event.endDate);

    return {
        type: 'doc',
        content: [
            { type: 'paragraph', content: [{ type: 'smartVariable', attrs: { id: 'greeting' } }] },
            paragraph($t('Kom je naar deze activiteit? Laat het ons weten, dan weten we op wie we kunnen rekenen.')),
            createInfoTable([
                {
                    label: $t('%ag'),
                    value: isOneDay
                        ? Formatter.capitalizeFirstLetter(Formatter.dateWithDay(event.startDate)) + '\n' + Formatter.time(event.startDate) + ' - ' + Formatter.time(event.endDate)
                        : Formatter.capitalizeFirstLetter(event.dateRange),
                },
                ...(place ? [{ label: $t('%aHB'), value: place, ...(location?.name && address ? { description: address } : {}) }] : []),
            ]),
            createLinkButton($t('Laat weten of je komt'), link),
            paragraph(),
            paragraph($t('Tot dan!')),
            paragraph(senderName),
            // Every email to members needs this
            { type: 'paragraph', content: [{ type: 'smartButtonInline', attrs: { id: 'unsubscribeUrl' }, content: [{ type: 'text', text: $t('%zu') }] }] },
        ],
    };
}

/** Emails members to ask if they come, or anything else to the members an administrator selected. */
export function useAttendanceEmails() {
    const present = usePresent();
    const organization = useOrganization();
    const platform = usePlatform();

    async function open(properties: { recipientFilterOptions: RecipientChooseOneOption[]; defaultSubject?: string; defaultContent?: JSONContent }) {
        await present({
            components: [
                new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('#email/EmailView.vue'), {
                        ...properties,
                        supportsTranslations: (organization.value ?? platform.value).language === null,
                    }),
                }),
            ],
            modalDisplayStyle: 'popup',
        });
    }

    async function invite(button: HTMLElement, { event, link, senderName, attendances }: { event: Event; link: string; senderName: string; attendances: EventAttendance[] }) {
        const unanswered = attendances.filter(a => !a.answer);
        const item = (name: string, recipients: EventAttendance[], filter: StamhoofdFilter | null, recipientsName?: string) => new ContextMenuItem({
            name,
            icon: 'email',
            rightText: Formatter.integer(recipients.length),
            disabled: !recipients.length,
            action: async () => {
                await open({
                    recipientFilterOptions: getAttendanceRecipientOptions(recipients, filter, recipientsName),
                    defaultSubject: $t('Kom je? {activity}', { activity: event.name.toString() }),
                    defaultContent: createInvitationContent(event, link, senderName),
                });
                return true;
            },
        });

        await new ContextMenu([[
            item($t('Iedereen'), attendances, null),
            item($t('Wie nog niet antwoordde'), unanswered, getUnansweredFilter(event), $t('Leden die nog niet antwoordden')),
        ]]).show({ button, xPlacement: 'left', yPlacement: 'bottom' });
    }

    async function email(attendances: EventAttendance[]) {
        await open({ recipientFilterOptions: getAttendanceRecipientOptions(attendances) });
    }

    return { invite, email };
}
