<template>
    <STListItem>
        <template #left>
            <RegistrationGroupThumbnail v-if="group" :group="group" :variant="color" :badge="badge" :count="visibleCount" :progress="progress" />
            <STThumbnail v-else icon="group" :variant="color" :badge="badge?.icon" :badge-variant="badge?.variant" :count="visibleCount" :progress="progress" size="large" />
        </template>
        <h3 class="style-title-list">
            {{ name }}
        </h3>
        <p v-if="placeholderString" class="style-description-small">
            {{ placeholderString }}
        </p>

        <p v-for="member of members" :key="member.id" class="button text reduce-height" @click="editMember(member)">
            <span>{{ member.member.name }}</span>
            <span class="icon arrow-right-small" />
        </p>

        <p v-for="member of invalidMembers" :key="member.id" v-tooltip="$t('%1C3')" class="button text error reduce-height" @click="editMember(member)">
            <span>{{ member.member.name }}</span>
            <span class="icon exclamation-two" />
        </p>
        <template #right>
            <div>
                <p v-if="total !== undefined" class="style-description-small">
                    {{ members.length + (invalidMembers?.length ?? 0) }} / {{ total }}
                </p>
                <p v-else-if="count !== undefined" class="style-description-small">
                    {{ count }}
                </p>
            </div>
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import RegistrationGroupThumbnail from '@stamhoofd/components/thumbnails/RegistrationGroupThumbnail.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { useMemberActions } from '@stamhoofd/components/members/classes/MemberActionBuilder.ts';
import type { Group, MemberResponsibility, PlatformMember } from '@stamhoofd/structures';
import type { ThumbnailBadge } from '@stamhoofd/ui/typography/ThumbnailBadge.ts';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';

const props = defineProps<{
    responsibility: MemberResponsibility;
    group: Group | null;
    members: PlatformMember[];
    invalidMembers: PlatformMember[];
    count?: number;
    progress?: number;
    total?: number;
}>();

const color = computed(() => {
    const icon = $icon.value;
    if (icon === 'success') return 'success';
    return 'gray';
});

const $icon = computed<'help' | 'success' | 'error' | undefined>(() => {
    if (props.invalidMembers.length) return 'error';

    const isOptional = $isOptional.value;
    if (!isOptional && props.count !== undefined) return 'success';

    const progress = props.progress;
    if (progress !== undefined) {
        if (progress === 0 && !isOptional) return 'help';
        if (progress > 1) return 'error';
        if (progress === 1) return 'success';
    }

    return undefined;
});

const badge = computed<ThumbnailBadge | null>(() => $icon.value ? { icon: $icon.value, variant: $icon.value === 'success' ? 'success' : undefined } : null);

/** The badge goes before the count, and no members means no number. */
const visibleCount = computed(() => badge.value ? undefined : (props.count || undefined));

const $isOptional = computed(() => !props.responsibility.minimumMembers);

const name = computed(() => {
    const name = props.responsibility.name;
    const group = props.group;
    if (group) {
        return `${name} van ${group.settings.name.toString()}`;
    }

    return name;
});

const placeholderString = computed(() => {
    if (!props.members.length) {
        if ($isOptional.value) {
            return 'Geen';
        }
        return 'Deze functie moet nog worden toegekend';
    }
    return '';
});

const actionBuilder = useMemberActions();

async function editMember(member: PlatformMember) {
    await actionBuilder().showMember(member);
}
</script>

<style lang="scss" scoped>
.extra-margin {
    margin-top: 7px;
}
</style>
