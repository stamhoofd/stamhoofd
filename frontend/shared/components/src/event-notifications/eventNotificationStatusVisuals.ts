import { EventNotificationStatus } from '@stamhoofd/structures';
import type { ListRowPill } from '#tables/classes/ListRow.ts';

export const eventNotificationStatusVisuals: Record<EventNotificationStatus, Omit<ListRowPill, 'label'>> = {
    [EventNotificationStatus.Draft]: { icon: 'edit' },
    [EventNotificationStatus.Pending]: { icon: 'clock', variant: 'warning' },
    [EventNotificationStatus.PartiallyAccepted]: { icon: 'partially', variant: 'secondary' },
    [EventNotificationStatus.Accepted]: { icon: 'success', variant: 'success' },
    [EventNotificationStatus.Rejected]: { icon: 'canceled', variant: 'error' },
};
