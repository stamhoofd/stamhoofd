import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { InMemoryTableAction } from '#tables/classes/TableAction.ts';
import type { usePresent } from '@stamhoofd/browser-navigation';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { Platform, PlatformMember } from '@stamhoofd/structures';
import { maxComparedMembers } from '@stamhoofd/structures/attendance/Attendance.js';
import { hasAttendanceFeature } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { Formatter } from '@stamhoofd/utility';

/** Shows the attendance of the selected members next to each other. */
export function createCompareAttendancesAction<T extends { id: string }>({ context, platform, present, getMembers }: {
    context: SessionContext;
    platform: Platform;
    present: ReturnType<typeof usePresent>;
    getMembers: (rows: T[]) => PlatformMember[];
}): InMemoryTableAction<T>[] {
    if (!context.organization || !hasAttendanceFeature({ platform, organization: context.organization })) {
        return [];
    }
    const createErrorMessage = (count: number, limit: number) => $t('Je kan de aanwezigheden van maximaal {limit} leden samen bekijken. Er zijn {count} leden geselecteerd.', { count: Formatter.float(count), limit: Formatter.float(limit) });

    return [new InMemoryTableAction<T>({
        name: $t('Aanwezigheden'),
        icon: 'check-list-filled',
        priority: 2,
        groupIndex: 6,
        fetchLimitSettings: { limit: maxComparedMembers, createErrorMessage },
        handler: async (rows) => {
            const members = getMembers(rows);
            if (members.length > maxComparedMembers) {
                Toast.error(createErrorMessage(members.length, maxComparedMembers)).show();
                return;
            }
            await present({
                components: [new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('./CompareAttendancesView.vue'), { members }),
                })],
                modalDisplayStyle: 'popup',
            });
        },
    })];
}
