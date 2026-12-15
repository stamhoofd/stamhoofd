<template>
    <LoadingViewTransition>
        <MemberSegmentedView v-if="member" :member="member" />
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import { useDismiss } from '@stamhoofd/browser-navigation';
import type { PlatformMember } from '@stamhoofd/structures';
import { PlatformFamily } from '@stamhoofd/structures';
import { shallowRef } from 'vue';
import LoadingViewTransition from '../containers/LoadingViewTransition.vue';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useLoadFamilyFromId } from '#members/hooks/useLoadFamily.ts';
import MemberSegmentedView from '../members/MemberSegmentedView.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

const props = defineProps<{
    memberId: string;
}>();

const member = shallowRef<PlatformMember | null>(null);
const loadFamilyFromId = useLoadFamilyFromId();
const dismiss = useDismiss();

const platform = usePlatform();
const organization = useOrganization();

async function fetchMember(id: string): Promise<PlatformMember> {
    const blob = await loadFamilyFromId(id);
    const family = PlatformFamily.create(blob, {
        platform: platform.value,
        contextOrganization: organization.value,
    });
    return family.members.find(m => m.id === id)!;
}

fetchMember(props.memberId)
    .then(m => member.value = m)
    .catch((error) => {
        reportBrowserException('browser.components.async_member_segmented_view', error);
        console.error(error);
        Toast.error($t('%1U7')).show();
        dismiss().catch(reportCaughtException('browser.navigation.dismiss'));
    });
</script>
