<template>
    <div v-if="isConfigured" id="judicial-record" class="container">
        <hr>
        <h2>{{ $t('Uittreksel strafregister') }}</h2>

        <STList>
            <STListItem class="left-center">
                <template #left>
                    <span :class="'icon ' + appearance.icon + ' ' + appearance.color" />
                </template>

                <h3 class="style-title-list">
                    {{ JudicialRecordHelper.getStatusName(judicialRecord.status) }}
                </h3>

                <p class="style-description-small">
                    {{ judicialRecord.description }}
                </p>
            </STListItem>
        </STList>
    </div>
</template>

<script setup lang="ts">
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import type { PlatformMember } from '@stamhoofd/structures';
import { JudicialRecordHelper, JudicialRecordStatus } from '@stamhoofd/structures';
import { computed } from 'vue';

defineOptions({
    inheritAttrs: false,
});

const props = defineProps<{
    member: PlatformMember;
}>();

const platform = usePlatform();
const organization = useOrganization();

const isConfigured = computed(() => JudicialRecordHelper.asksForExtract({ platform: platform.value, organization: organization.value }));

const judicialRecord = computed(() => props.member.judicialRecord);

/** One icon per status, so the block reads at a glance rather than by its words. */
const appearance = computed((): { icon: string; color: string } => {
    switch (judicialRecord.value.status) {
        case JudicialRecordStatus.Ok:
            return { icon: 'success', color: 'green' };
        case JudicialRecordStatus.ConditionallyAccepted:
            return { icon: 'success', color: 'purple' };
        case JudicialRecordStatus.UnderReview:
            return { icon: 'clock', color: 'yellow' };
        case JudicialRecordStatus.Required:
        case JudicialRecordStatus.TemporarilyRejected:
            return { icon: 'warning', color: 'error' };
        case JudicialRecordStatus.PermanentlyRejected:
            return { icon: 'canceled', color: 'error' };
        case JudicialRecordStatus.NotRequired:
            return { icon: 'info', color: 'gray' };
    }
});
</script>
