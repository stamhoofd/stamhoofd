import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import type { PlatformMember } from '@stamhoofd/structures';
import { hasAttendanceFeature } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import type { ComputedRef } from 'vue';
import { computed } from 'vue';

/** Whether attendance is turned on for a member. Only then they have a nickname, and choose if other members can see them. */
export function useHasAttendance(getMember: () => PlatformMember): ComputedRef<boolean> {
    const currentOrganization = useOrganization();
    const platform = usePlatform();

    return computed(() => {
        // Without a current organization, one of the organizations of the member is enough
        const organizations = currentOrganization.value ? [currentOrganization.value] : getMember().filterOrganizations({ currentPeriod: true });
        return hasAttendanceFeature({ platform: platform.value })
            || organizations.some(organization => hasAttendanceFeature({ platform: platform.value, organization }));
    });
}
