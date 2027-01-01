import { reportBrowserException } from '#errors/reportCaughtException.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';
import { useGlobalEventListener } from '#hooks/useGlobalEventListener.ts';
import type { TableAction } from '#tables/classes/TableAction.ts';
import { InMemoryTableAction } from '#tables/classes/TableAction.ts';
import type { Decoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PlatformMember } from '@stamhoofd/structures';
import { MemberTrustDetails, MemberTrustRequest, MemberTrustStatus } from '@stamhoofd/structures/attendance/MemberTrust.js';
import type { ComputedRef, Ref } from 'vue';
import { computed, reactive, ref, watch } from 'vue';

/** Whether the organization trusts a member. Until then, the member does not see who else comes to an event. */
export function useMemberTrust(member: ComputedRef<PlatformMember>, isEnabled: ComputedRef<boolean>) {
    const context = useContext();
    const owner = useRequestOwner();
    const details = ref(null) as Ref<MemberTrustDetails | null>;
    const saving = ref(false);
    let lastRequest = 0;

    async function request(method: 'GET' | 'POST', memberId: string, body?: MemberTrustRequest) {
        const id = ++lastRequest;
        const response = await context.value.authenticatedServer.request({
            method,
            path: `/organization/members/${memberId}/trust`,
            body,
            decoder: MemberTrustDetails as Decoder<MemberTrustDetails>,
            shouldRetry: false,
            // A decision is also saved when the view closes
            owner: method === 'GET' ? owner : undefined,
        });
        // The view can already show another member, or something newer
        if (memberId === member.value.id) {
            if (id === lastRequest) {
                details.value = response.data;
            } else if (method === 'POST') {
                // What was loaded in the meantime can be from before this decision
                await load();
            }
        }
    }

    async function load() {
        if (!isEnabled.value) {
            return;
        }
        try {
            await request('GET', member.value.id);
        } catch (error) {
            // The view works without it
            if (!Request.isNetworkError(error)) {
                reportBrowserException('browser.attendance.trust', error);
            }
        }
    }

    watch([() => member.value.id, isEnabled], async () => {
        details.value = null;
        await load();
    }, { immediate: true });
    // An administrator who registers a member also trusts them
    useGlobalEventListener('members-added', load);
    useGlobalEventListener('registrations-deleted', load);

    async function decide(trusted: boolean) {
        if (saving.value) {
            return;
        }
        saving.value = true;
        // The view can show another member once it is saved
        const { id, patchedMember: { details: { firstName: name } } } = member.value;
        try {
            await request('POST', id, MemberTrustRequest.create({ trusted }));
            Toast.success(trusted
                ? $t('{name} ziet nu wie er naar activiteiten komt', { name })
                : $t('{name} ziet niet wie er naar activiteiten komt. Je kan dit later aanpassen via de knop met de drie puntjes.', { name })).show();
        } catch (error) {
            Toast.fromError(error).show();
        }
        saving.value = false;
    }

    function getActions(): TableAction<PlatformMember>[] {
        if (!details.value?.registeredAt) {
            return [];
        }
        const isTrusted = details.value.status === MemberTrustStatus.Trusted;
        return [new InMemoryTableAction<PlatformMember>({
            name: isTrusted ? $t('Niet meer vertrouwen') : $t('Vertrouwen'),
            icon: isTrusted ? 'clock' : 'success',
            priority: -1,
            groupIndex: 1,
            singleSelection: true,
            handler: async () => await decide(!isTrusted),
        })];
    }

    return reactive({
        details,
        saving,
        /** The member registered, and nobody confirmed or declined them yet. */
        isUnknown: computed(() => !!details.value?.registeredAt && details.value.status === null),
        decide,
        getActions,
    });
}
