import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useContext } from '#hooks/useContext.ts';
import { useFeatureFlag } from '#hooks/useFeatureFlag.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { PlatformMember } from '@stamhoofd/structures';
import { MemberAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';

/** The recorded attendance of a member, for administrators. */
export function useMemberAttendances() {
    const context = useContext();
    const owner = useRequestOwner();
    const auth = useAuth();
    const organization = useOrganization();
    const getFeatureFlag = useFeatureFlag();
    const present = usePresent();

    function canView(member: PlatformMember) {
        return !!organization.value && getFeatureFlag(attendanceFeatureFlag) && auth.canAccessMemberOfOrganization(member);
    }

    async function load(member: PlatformMember): Promise<MemberAttendance[]> {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: `/organization/members/${member.id}/attendances`,
            decoder: new ArrayDecoder(MemberAttendance as Decoder<MemberAttendance>),
            shouldRetry: false,
            owner,
        });
        return response.data;
    }

    async function open(member: PlatformMember, { onClosed }: { onClosed?: () => void } = {}) {
        await present({
            components: [new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('./MemberAttendancesView.vue'), { member }),
                onVnodeUnmounted: onClosed,
            })],
            modalDisplayStyle: 'popup',
        });
    }

    return { canView, load, open };
}
