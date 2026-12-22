<template>
    <STView v-if="!isExpected" :title="$t('Je hoeft nu niets te doen')" data-testid="judicial-record-not-expected">
        <STMessageBox variant="info">
            {{ judicialRecord.description }}
        </STMessageBox>

        <STButtonBar>
            <STButton variant="primary" data-testid="judicial-record-leave" @click="leave">
                {{ $t('Naar het ledenportaal') }}
            </STButton>
        </STButtonBar>
    </STView>

    <div v-else class="st-view">
        <STNavigationBar :title="$t('%1QC')" />

        <main>
            <p class="style-title-prefix">
                {{ $t('%1WP', { current: stepNumber.toString(), total: stepCount.toString() }) }}
            </p>

            <h1>
                {{ $t('%1QC') }}
            </h1>

            <p>
                {{ onBehalfOfMember
                    ? $t('%aER', { member: member.patchedMember.firstName, reviewer })
                    : $t('%aDi', { reviewer }) }}
            </p>

            <STList>
                <STListItem class="left-center">
                    <template #left>
                        <span class="icon user" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%aAy') }}
                    </h3>
                    <p class="style-description-small">
                        {{ whoCanOpen }}
                    </p>
                </STListItem>

                <STListItem class="left-center">
                    <template #left>
                        <span class="icon privacy" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%aCp') }}
                    </h3>
                    <p class="style-description-small">
                        {{ onBehalfOfMember
                            ? $t('%aEb', { member: member.patchedMember.firstName })
                            : $t('%aAf') }}
                    </p>
                </STListItem>

                <STListItem class="left-center">
                    <template #left>
                        <span class="icon clock" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%aCF') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%aCJ') }}
                    </p>
                </STListItem>
            </STList>
            <hr>
            <Checkbox v-model="consent" data-testid="judicial-record-consent">
                <I18nComponent :t="consentText">
                    <template #button="{ content }">
                        <a :href="privacy?.url!" class="inline-link" rel="nofollow noreferrer noopener" target="_blank">{{ content }}</a>
                    </template>
                </I18nComponent>
            </Checkbox>

            <template v-if="!$isMobile">
                <p class="style-button-bar right-align">
                    <button class="button primary" type="button" :disabled="!consent" data-testid="judicial-record-continue" @click="goToDelivery">
                        <span>{{ $t('%16p') }}</span>
                        <span class="icon arrow-right" />
                    </button>
                </p>
            </template>
        </main>

        <STToolbar v-if="$isMobile">
            <template #right>
                <button class="button primary" type="button" :disabled="!consent" data-testid="judicial-record-continue" @click="goToDelivery">
                    <span>{{ $t('%16p') }}</span>
                    <span class="icon arrow-right" />
                </button>
            </template>
        </STToolbar>
    </div>
</template>

<script setup lang="ts">
import I18nComponent from '@stamhoofd/frontend-i18n/I18nComponent';
import { JudicialRecordStatus } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import { computed, ref } from 'vue';
import Checkbox from '../inputs/Checkbox.vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import { usePlatform } from '../hooks/usePlatform';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import STToolbar from '../navigation/STToolbar.vue';
import { useNavigationActions } from '../types/NavigationActions';
import type { JudicialRecordStepProps } from './JudicialRecordStepProps';

const props = defineProps<JudicialRecordStepProps>();

const navigate = useNavigationActions();
const platform = usePlatform();
const consent = ref(false);

/**
 * The link of an old email, or one that another parent already used, still opens this step while the server would
 * refuse another extract. Not reactive: delivering changes the status while this step is still in the stack.
 */
const judicialRecord = props.member.judicialRecord;
const isExpected = judicialRecord.status === JudicialRecordStatus.Required
    || judicialRecord.status === JudicialRecordStatus.TemporarilyRejected;

const reviewer = computed(() => STAMHOOFD.userMode === 'organization' ? $t('%aCq') : $t('%aB5'));

/** The full administrators of an individual organization review without being appointed, those of a platform do not. */
const whoCanOpen = computed(() => STAMHOOFD.userMode === 'organization'
    ? $t('Enkel de hoofdbeheerders van {reviewer} en wie zij als controleur aanduiden. Andere beheerders zien enkel de status (bv. ‘Gecontroleerd’).', { reviewer: reviewer.value })
    : $t('%aB3', { reviewer: reviewer.value }));

/**
 * The document is shared with whoever reviews it, so link their privacy policy: the platform's in
 * platform mode, and otherwise the one of an organization the member is registered with.
 */
const privacy = computed(() => {
    const platformPolicy = platform.value.config.privacy.policies[0];
    if (platformPolicy?.url) {
        return {
            url: platformPolicy.url,
            name: platformPolicy.name || $t('%aCd'),
        };
    }

    for (const organization of props.member.filterOrganizations({ currentPeriod: true })) {
        if (organization.meta.privacyPolicyUrl) {
            return {
                url: organization.meta.privacyPolicyUrl,
                name: $t('%aCd'),
            };
        }
        if (organization.meta.privacyPolicyFile) {
            return {
                url: organization.meta.privacyPolicyFile.getPublicPath(),
                name: $t('%aCd'),
            };
        }
    }
    return null;
});

/**
 * The privacy policy is part of the sentence the member agrees to, not a footnote under it, so the
 * link goes inside the checkbox label. A label does nothing for clicks on interactive descendants,
 * so the link does not toggle the checkbox.
 */
const consentText = computed(() => {
    const sentence = props.onBehalfOfMember
        ? $t('%aBV', { member: props.member.patchedMember.firstName, reviewer: reviewer.value })
        : $t('%aCy', { reviewer: reviewer.value });

    if (!privacy.value) {
        return sentence;
    }
    return sentence + ' <button>' + privacy.value.name + '</button>';
});

async function leave() {
    await props.dismissHandler(navigate);
}

async function goToDelivery() {
    await props.saveHandler(navigate);
}
</script>
