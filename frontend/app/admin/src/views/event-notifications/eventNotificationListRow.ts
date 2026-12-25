import { eventNotificationStatusVisuals } from '@stamhoofd/components/event-notifications/eventNotificationStatusVisuals.ts';
import type { ListRow } from '@stamhoofd/components/tables/classes/ListRow.ts';
import { getListPeriod } from '@stamhoofd/components/tables/getListPeriod.ts';
import type { EventNotification } from '@stamhoofd/structures';
import { EventNotificationStatus } from '@stamhoofd/structures';

export const eventNotificationListRow: ListRow<EventNotification> = {
    getTitle: ({ events }) => events.map(event => event.name).join(', ') || $t('%CL'),
    isDefaultField: column => column.enabled && column.id !== 'organization.uriPadded',
    getContent(notification, fields) {
        const status = fields.text('status');
        const submittedAt = fields.text('submittedAt');
        // The pill then already says that it is submitted
        const isSubmitted = status && notification.status === EventNotificationStatus.Pending;
        return {
            facts: [getListPeriod(notification, fields), fields.text('organization.name')],
            note: submittedAt && !isSubmitted ? $t('Ingediend {date}', { date: submittedAt }) : submittedAt,
            // Also when it is accepted: that is what someone looks for here
            pills: [status ? { label: status, ...eventNotificationStatusVisuals[notification.status] } : undefined],
        };
    },
};
