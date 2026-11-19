<template>
    <div v-if="isVisible" id="judicial-record" class="container">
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

                <p v-if="restsOnDecision && record?.comment" class="style-description-small pre-wrap">
                    {{ $t('Opmerking: {comment}', { comment: record.comment }) }}
                </p>

                <p class="style-description-small">
                    {{ judicialRecord.description }}
                </p>

                <p v-if="reviewedByDescription" class="style-description-small">
                    {{ reviewedByDescription }}
                </p>

                <p v-if="canDeliver" class="style-button-bar">
                    <button class="button primary small" type="button" data-testid="judicial-record-upload" @click="startDelivery">
                        <span class="icon upload" />
                        <span>{{ $t('Uploaden') }}</span>
                    </button>
                </p>
            </STListItem>
        </STList>
    </div>
</template>

<script setup lang="ts">
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { judicialRecordDeliveryFlowFirstStep } from '#judicial-record/judicialRecordDeliveryFlow.ts';
import type { PlatformMember } from '@stamhoofd/structures';
import { JudicialRecordHelper, JudicialRecordStatus } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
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

/**
 * The status is behind a right of its own, which a member does not need for their own file.
 *
 * The block itself is shown whatever the status is, including `Niet vereist`: a reader who may see the status
 * has to be able to tell "nothing is required of this member" apart from "this screen is not showing it".
 */
const isVisible = computed(() => isConfigured.value
    && (auth.isOwnMember(props.member) || auth.hasMemberAccessRight(props.member, AccessRight.MemberViewJudicialRecord)));

const judicialRecord = computed(() => props.member.judicialRecord);
const record = computed(() => props.member.patchedMember.judicialRecord);

/**
 * Whether the status shown is the decision on the delivered extract. Once that decision expired, or the member is no
 * longer the person it was about, the status is about something else and nothing of the old extract belongs next to it.
 */
const restsOnDecision = computed(() => {
    const status = judicialRecord.value.status;
    return status === JudicialRecordStatus.Ok
        || status === JudicialRecordStatus.ConditionallyAccepted
        || status === JudicialRecordStatus.TemporarilyRejected
        || status === JudicialRecordStatus.PermanentlyRejected;
});

/** A temporary rejection asks the member for another extract, so it is as open to a delivery as a first request. */
const canDeliver = computed(() => {
    return (judicialRecord.value.status === JudicialRecordStatus.Required
        || judicialRecord.value.status === JudicialRecordStatus.TemporarilyRejected)
        && (auth.isOwnMember(props.member) || auth.hasMemberAccessRight(props.member, AccessRight.MemberViewJudicialRecord));
});

/** One icon per status, so the block reads at a glance rather than by its words. */
const appearance = computed((): { icon: string; color: string } => {
    switch (judicialRecord.value.status) {
        case JudicialRecordStatus.Ok:
            return { icon: 'success', color: 'green' };
        case JudicialRecordStatus.ConditionallyAccepted:
            return { icon: 'success', color: 'green' };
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

/**
 * Who took the decision the description is about, in the words this reader is entitled to: a reviewer reads the name,
 * everyone else reads whether it was the checks, the organization or the platform.
 *
 * Only while the status rests on that decision: once it expired or the member no longer needs an extract, the
 * description is about something else.
 */
const reviewedByDescription = computed(() => {
    if (!restsOnDecision.value || !record.value) {
        return '';
    }

    const name = record.value.reviewDetails?.name;

    if (name) {
        return $t('Door {name}', { name });
    }

    const reviewedBy = record.value.reviewedBy;

    return reviewedBy === null ? '' : JudicialRecordHelper.getReviewedByName(reviewedBy);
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
                        onBehalfOfMember: !auth.isOwnMember(props.member),
                        dismissHandler: async navigate => await navigate.dismiss({ force: true }),
                    }),
                ),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}
</script>

<style lang="scss" scoped>
// Next to a status rather than closing the page, so it is the size of a line of text and not of a page action
.button.primary.small {
    height: 32px;
    padding: 0 15px;
}
</style>
