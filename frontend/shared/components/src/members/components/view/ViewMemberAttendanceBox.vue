<template>
    <div v-if="attendances.length" class="container" data-testid="member-attendance-box">
        <STSeparator />
        <STTitle :level="2">
            {{ $t('Aanwezigheden') }}
        </STTitle>
        <STProportionBar selectable v-bind="proportions" @click="open(member, { onClosed: refresh })" />
    </div>
</template>

<script setup lang="ts">
import { getAttendanceProportions } from '#attendance/getAttendanceProportions.ts';
import { useMemberAttendances } from '#attendance/useMemberAttendances.ts';
import { reportBrowserException } from '#errors/reportCaughtException.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { Request } from '@stamhoofd/common-networking';
import type { PlatformMember } from '@stamhoofd/structures';
import type { MemberAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import STProportionBar from '@stamhoofd/ui/feedback/STProportionBar.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import type { Ref } from 'vue';
import { computed, ref, watch } from 'vue';

defineOptions({
    inheritAttrs: false,
});

/** How often a member was present. Only shown once attendance was recorded for them. */
const props = defineProps<{
    member: PlatformMember;
}>();

const organization = useOrganization();
const { canView, load, open } = useMemberAttendances();
const attendances = ref([]) as Ref<MemberAttendance[]>;

const proportions = computed(() => {
    const period = organization.value?.period.period;
    const current = attendances.value.filter(a => a.periodId === period?.id);
    return current.length ? getAttendanceProportions(current, period?.nameShort) : getAttendanceProportions(attendances.value);
});

async function refresh() {
    const { member } = props;
    try {
        const loaded = canView(member) ? await load(member) : [];
        if (member.id === props.member.id) {
            attendances.value = loaded;
        }
    } catch (error) {
        // The view works without it
        if (!Request.isNetworkError(error)) {
            reportBrowserException('browser.attendance.member', error);
        }
    }
}

watch(() => props.member.id, async () => {
    attendances.value = [];
    await refresh();
}, { immediate: true });
</script>
