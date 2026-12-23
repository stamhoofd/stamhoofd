<template>
    <STThumbnail
        v-tooltip="tooltip"
        :src="photo?.getPathForSize(36, 36)"
        :srcset="srcset"
        fit="full"
        :variant="photo ? 'white' : undefined"
        :initials="group.settings.getShortCode(2)"
        :color="ColorHelper.getColorForId(group.id)"
        icon="group"
        :badge="badge?.icon"
        :badge-variant="badge?.variant"
        size="large"
    />
</template>

<script lang="ts" setup>
import type { Group } from '@stamhoofd/structures';
import { GroupType } from '@stamhoofd/structures';
import type { ThumbnailBadge } from '@stamhoofd/ui/typography/ThumbnailBadge.ts';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import { ColorHelper } from '../ColorHelper.ts';
import { useOrganization } from '../hooks/useOrganization.ts';
import { usePlatform } from '../hooks/usePlatform.ts';
import { getGroupSquarePhoto } from './groupSquarePhoto.ts';

const props = defineProps<{
    group: Group;
    /** Hides the badge with the type or status of the group, e.g. where the title already shows it. */
    hideBadge?: boolean;
}>();

const organization = useOrganization();
const platform = usePlatform();

const isDifferentPeriod = computed(() => !!organization.value && organization.value.period.period.id !== props.group.periodId);

const photo = computed(() => getGroupSquarePhoto(props.group, platform.value));
const srcset = computed(() => photo.value ? [1, 2, 3].map(scale => `${photo.value!.getPathForSize(36 * scale, 36 * scale)} ${scale}x`).join(', ') : undefined);

const badge = computed<ThumbnailBadge | null>(() => {
    if (props.hideBadge) {
        return null;
    }
    if (props.group.type === GroupType.WaitingList) {
        return { icon: 'clock' };
    }
    if (isDifferentPeriod.value) {
        return { icon: 'lock' };
    }
    if (props.group.notYetOpen) {
        return { icon: 'dot', variant: 'warning' };
    }

    const { group } = props;
    const isWaitingListOpen = !!group.waitingList && !group.waitingList.closed;
    if (group.closed || (!isWaitingListOpen && group.settings.getRemainingStockIncludingPricesAndOptions(group) === 0)) {
        return { icon: 'dot', variant: 'error' };
    }
    return { icon: 'dot', variant: 'success' };
});

const tooltip = computed(() => {
    if (isDifferentPeriod.value) {
        return $t('%1cE');
    }
    if (props.group.closed) {
        return $t('%1Yj');
    }
    return undefined;
});
</script>
