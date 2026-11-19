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

                <p v-if="record?.comment" class="style-description-small pre-wrap">
                    {{ $t('Opmerking: {comment}', { comment: record.comment }) }}
                </p>

                <p class="style-description-small">
                    {{ judicialRecord.description }}
                </p>

                <p v-if="lastCheckedDescription" class="style-description-small">
                    {{ lastCheckedDescription }}
                </p>
            </STListItem>
        </STList>

        <p v-if="canDeliver" class="style-button-bar">
            <button class="button primary" type="button" data-testid="judicial-record-upload" @click="startDelivery">
                <span class="icon upload" />
                <span>{{ $t('Uploaden voor {name}', { name: member.patchedMember.firstName }) }}</span>
            </button>
        </p>
    </div>
</template>

<script setup lang="ts">
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import type { PlatformMember } from '@stamhoofd/structures';
import { JudicialRecordHelper, JudicialRecordStatus } from '@stamhoofd/structures';
import { judicialRecordDeliveryFlowFirstStep } from '#judicial-record/judicialRecordDeliveryFlow.ts';
import { Formatter } from '@stamhoofd/utility';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { computed } from 'vue';

defineOptions({
    inheritAttrs: false,
});

const props = defineProps<{
    member: PlatformMember;
}>();

const platform = usePlatform();
const organization = useOrganization();
const auth = useAuth();
const present = usePresent();

const isConfigured = computed(() => JudicialRecordHelper.asksForExtract({ platform: platform.value, organization: organization.value }));

const judicialRecord = computed(() => props.member.judicialRecord);
const record = computed(() => props.member.patchedMember.judicialRecord);

/** A temporary rejection asks the member for another extract, so it is as open to a delivery as a first request. */
const canDeliver = computed(() => {
    return (judicialRecord.value.status === JudicialRecordStatus.Required
        || judicialRecord.value.status === JudicialRecordStatus.TemporarilyRejected)
        && auth.canAccessPlatformMember(props.member, PermissionLevel.Full);
});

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

const lastCheckedDescription = computed(() => {
    const reviewedAt = record.value?.reviewedAt;

    return reviewedAt ? $t('Gecontroleerd op {date}', { date: Formatter.date(reviewedAt, true) }) : '';
});

/**
 * The same three steps as in the member portal, but presented as a popup on top of the member
 * detail rather than pushed onto a tab: the detail is itself a popup, so pushing would bury it.
 */
async function startDelivery() {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(
                    judicialRecordDeliveryFlowFirstStep.component,
                    judicialRecordDeliveryFlowFirstStep.props({
                        member: props.member,
                        onBehalfOfMember: true,
                        dismissHandler: async navigate => await navigate.dismiss({ force: true }),
                    }),
                ),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}
</script>
