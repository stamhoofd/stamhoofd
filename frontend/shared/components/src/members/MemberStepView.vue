<template>
    <component :is="categorized && !isDuplicate ? CategorizedView : SaveView" :title="title" :loading="loading" :action="isDuplicate ? { type: 'next' } : action" data-testid="member-step" @save="save">
        <template v-if="isDuplicate">
            <h1>{{ $t('%dx', {member: cloned.patchedMember.details.firstName}) }}</h1>
            <p>{{ $t('%dy', {member: cloned.patchedMember.details.firstName}) }}</p>

            <STErrorsDefault :error-box="errors.errorBox" />

            <STInputBox error-fields="code" :error-box="errors.errorBox" class="max" :title="$t(`%wE`)">
                <CodeInput v-model="code" :code-length="16" :space-length="4" :numbers-only="false" @complete="save" />
            </STInputBox>

            <hr>
            <h2>{{ $t('%dz') }}</h2>

            <STList class="illustration-list">
                <STListItem v-if="!isAdmin" class="left-center">
                    <template #left>
                        <STThumbnail size="large" icon="email" variant="gray" badge="search" />
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%e1') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%e2') }}
                    </p>
                </STListItem>

                <STListItem v-if="!isAdmin" class="left-center" :selectable="true" @click="sendSecurityCodeViaEmail">
                    <template #left>
                        <STThumbnail size="large" icon="email" badge="send" />
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%Zb3') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%Zau') }}
                    </p>

                    <template #right>
                        <Spinner v-if="sendingCode === SecurityCodeSendMethod.Email" />
                        <span v-else class="icon arrow-right-small" />
                    </template>
                </STListItem>

                <STListItem v-if="!isAdmin" class="left-center" :selectable="true" @click="startSecurityCodeViaSMS">
                    <template #left>
                        <STThumbnail size="large" icon="smartphone" badge="send" />
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%ZbE') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%Zan', {member: cloned.patchedMember.details.firstName}) }}
                    </p>

                    <template #right>
                        <span class="icon arrow-right-small" />
                    </template>
                </STListItem>

                <STListItem v-if="!isAdmin" class="left-center">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/communication.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%Zuz', {contact: contactInfo.contact}) }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%Zwn', contactInfo) }}
                    </p>
                </STListItem>

                <STListItem v-if="isAdmin" class="left-center">
                    <template #left>
                        <OrganizationThumbnail v-if="!isPlatform" :organization="organization" />
                        <PlatformThumbnail v-else />
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%ZwX') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%Zwx') }}
                    </p>
                </STListItem>

                <STListItem v-if="isAdmin && isOrgMember" class="left-center">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/communication.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%Zts') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%Zvf', {org: organization.name}) }}
                    </p>
                </STListItem>

                <STListItem v-if="isAdmin && !isOrgMember" class="left-center">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/communication.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%ZuD') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%ZuW', {member: cloned.patchedMember.details.firstName}) }}
                    </p>
                </STListItem>
            </STList>
        </template>
        <component :is="component" v-else :title="title" :validator="errors.validator" :parent-error-box="errors.errorBox" :member="cloned" :will-mark-reviewed="willMarkReviewed" v-bind="$attrs" :level="1" />
    </component>
</template>

<script setup lang="ts">
import type { Decoder } from '@stamhoofd/common-encoding';
import { patchContainsChanges } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, NavigationController, useDismiss, usePop, usePresent, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { Address, PlatformMember, ReviewTimeType } from '@stamhoofd/structures';
import { SecurityCodeSendMethod, SendMemberSecurityCodeRequest, SendMemberSecurityCodeResponse, Version } from '@stamhoofd/structures';
import type { ComponentOptions, Ref } from 'vue';
import { computed, onActivated, ref } from 'vue';

import { isSimpleError, isSimpleErrors, SimpleError } from '@stamhoofd/common-errors';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { Formatter } from '@stamhoofd/utility';
import { useAppContext } from '#context/appContext.ts';
import { useContext } from '#hooks/useContext.ts';
import { useRequiredOrganization } from '#hooks/useOrganization.ts';
import { ErrorBox } from '../errors/ErrorBox';
import { useErrors } from '../errors/useErrors';
import CodeInput from '../inputs/CodeInput.vue';
import { CenteredMessage } from '../overlays/CenteredMessage';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { NavigationActions } from '../types/NavigationActions';
import { usePlatformFamilyManager } from './PlatformFamilyManager';

import OrganizationThumbnail from '#thumbnails/OrganizationThumbnail.vue';
import PlatformThumbnail from '#thumbnails/PlatformThumbnail.vue';
import type { ViewAction } from '@stamhoofd/ui/actions/viewAction';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import CategorizedView from '#layout/categorized-view/CategorizedView.vue';
import SaveView from '#navigation/SaveView.vue';
import { provideFilledStep } from '#navigation/useStepButton.ts';
import Spinner from '#Spinner.vue';

defineOptions({
    inheritAttrs: false,
});

const props = withDefaults(
    defineProps<{
        title: string;
        action?: ViewAction;
        component: ComponentOptions;
        /** Wrap in a CategorizedView; only for components built from CategorizedBoxes (EditMemberAllBox) */
        categorized?: boolean;
        // do not change this
        member: PlatformMember;
        markReviewed?: ReviewTimeType[];
        getMarkReviewed?: ((member: PlatformMember) => ReviewTimeType[]) | null;
        saveHandler?: ((navigate: NavigationActions) => Promise<void> | void) | null;
    }>(), {
        action: () => ({ type: 'save' } as const),
        categorized: false,
        saveHandler: null,
        markReviewed: () => [],
        getMarkReviewed: null,
    },
);

// We use a clone, so we don't propate the patches to the rest of the app until the save was successful
const cloned = ref(props.member.clone() as any) as Ref<PlatformMember>;

onActivated(() => {
    /**
     * Update the clone when the component is activated again
     * because the member could have been patched in other steps.
     */
    const newClone = props.member.clone();
    newClone.addPatch(cloned.value.patch);
    cloned.value = newClone;
});

// Opened to check details that were filled in before, such as last year
const reviewTypes = [...props.markReviewed, ...(props.getMarkReviewed?.(props.member) ?? [])];
const { reviewTimes } = props.member.patchedMember.details;
if (reviewTypes.length > 0) {
    provideFilledStep(reviewTypes.every(type => reviewTimes.isReviewed(type)));
}

const show = useShow();
const present = usePresent();
const dismiss = useDismiss();
const pop = usePop();
const loading = ref(false);
const errors = useErrors();
const manager = usePlatformFamilyManager();
const app = useAppContext();
const isAdmin = app === 'dashboard' || app === 'admin';
const willMarkReviewed = !isAdmin;
const isDuplicate = ref<string | null>(null);
const code = ref('');
const context = useContext();
const owner = useRequestOwner();

// The method that is currently being sent (used to show a spinner), null when idle
const sendingCode = ref<SecurityCodeSendMethod | null>(null);

// The number of times an SMS was already sent without a specific phone number. Used by the backend to
// cycle through the known phone numbers when the user chooses to send to any known number.
const smsTryCount = ref(0);

/**
 * Perform the request. Throws on failure and shows a success toast on success.
 * For SMS, phone is the number the user filled in (the backend only sends if it matches a known number).
 * When phone is null the backend cycles through the known numbers based on tryCount.
 */
async function requestSecurityCode(method: SecurityCodeSendMethod, phone: string | null) {
    if (!isDuplicate.value) {
        return;
    }
    const response = await context.value.authenticatedServer.request({
        method: 'POST',
        path: '/members/security-code',
        body: SendMemberSecurityCodeRequest.create({
            memberId: isDuplicate.value,
            firstName: cloned.value.patchedMember.details.firstName,
            lastName: cloned.value.patchedMember.details.lastName,
            birthDay: cloned.value.patchedMember.details.birthDay,
            method,
            phone,
            tryCount: smsTryCount.value,
        }),
        decoder: SendMemberSecurityCodeResponse as Decoder<SendMemberSecurityCodeResponse>,
        owner,
    });

    if (method === SecurityCodeSendMethod.SMS) {
        if (phone === null) {
            // Cycle to the next known number the next time we send to any number
            smsTryCount.value += 1;
        }
        Toast.success($t('%ZbG', { recipient: response.data.maskedRecipient })).setHide(30_000).show();
    } else {
        Toast.success($t('%Zb6')).setHide(30_000).show();
    }
}

async function sendSecurityCodeViaEmail() {
    if (sendingCode.value) {
        return;
    }
    sendingCode.value = SecurityCodeSendMethod.Email;
    try {
        await requestSecurityCode(SecurityCodeSendMethod.Email, null);
    } catch (e) {
        Toast.fromError(e).show();
    }
    sendingCode.value = null;
}

// Ask for the phone number in an extra step, then send the SMS to it (if we know it for this member).
async function startSecurityCodeViaSMS() {
    if (sendingCode.value) {
        return;
    }
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('./SendMemberSecurityCodeSMSView.vue'), {
                    memberName: cloned.value.patchedMember.details.firstName,
                    sendHandler: async (phone: string) => {
                        await requestSecurityCode(SecurityCodeSendMethod.SMS, phone);
                    },
                }),
            }),
        ],
        modalDisplayStyle: 'sheet',
    });
}

function patchMemberWithReviewed(member: PlatformMember) {
    const extra = props.getMarkReviewed ? props.getMarkReviewed(member) : [];
    const markReviewed = Formatter.uniqueArray([...props.markReviewed, ...extra]);
    if (markReviewed.length && willMarkReviewed) {
        const times = member.patchedMember.details.reviewTimes.clone();

        for (const r of markReviewed) {
            times.markReviewed(r, new Date());
        }

        member.addDetailsPatch({
            reviewTimes: times,
        });
    }
}

async function save() {
    if (loading.value) {
        return;
    }

    loading.value = true;

    try {
        if (!await errors.validator.validate()) {
            loading.value = false;
            return;
        }

        if (isDuplicate.value) {
            if (code.value.length !== 16) {
                errors.errorBox = new ErrorBox(new SimpleError({
                    code: 'invalid_field',
                    message: $t('%zO'),
                    field: 'code',
                }));
                loading.value = false;
                return;
            }

            // Set security code on member details - this allows the backend to go through with the request
            cloned.value.addDetailsPatch({
                securityCode: code.value,
            });
        }

        const old = cloned.value.member.details.address;
        const updated = cloned.value.patchedMember.details.address;

        if (old !== null && updated !== null && old.toString() !== updated.toString()) {
            await modifyAddress(old, updated);
        }

        // Extra clone for saving, so the view doesn't change during saving
        const saveClone = cloned.value.clone();
        patchMemberWithReviewed(saveClone);
        await manager.save(saveClone.family.members);
        props.member.family.copyFromClone(saveClone.family);

        // Note: we don't yet update our local 'cloned' value. We'll do so if we ever return to this view (onActivated will update it).

        if (isDuplicate.value) {
            Toast.success($t('%Bl', { name: cloned.value.patchedMember.details.firstName })).show();
            isDuplicate.value = null;
        }

        if (props.saveHandler) {
            await props.saveHandler({
                show, present, dismiss, pop,
            });
        } else {
            await pop({ force: true });
        }
    } catch (e) {
        if (isSimpleError(e) || isSimpleErrors(e)) {
            // security codes are not available for userMode organization
            if (e.hasCode('known_member_missing_rights')) {
                const meta = isSimpleErrors(e) ? e.errors.find(er => er.hasCode('known_member_missing_rights'))?.meta : e.meta;
                if (typeof meta === 'object' && meta !== null && 'id' in meta && typeof meta.id === 'string') {
                    isDuplicate.value = meta.id;
                    loading.value = false;
                    return;
                }
            }
        }
        errors.errorBox = new ErrorBox(e);
    }
    loading.value = false;
}

async function modifyAddress(from: Address, to: Address) {
    const occurrences = cloned.value.family.getAddressOccurrences(from, { memberId: props.member.patchedMember.id });

    if (occurrences.length === 0) {
        return;
    }

    if (!await CenteredMessage.confirm({
        title: $t('%zP'),
        confirmText: $t('%zQ'),
        description: from.shortString() + ' ' + $t('%zR') + ' ' + Formatter.joinLast(occurrences, ', ', ' ' + $t('%M1') + ' ') + $t('%zS') + ' ' + to.shortString() + '.',
        cancelText: $t('%zT'),
        destructive: false,
    })) {
        return;
    }

    cloned.value.family.updateAddress(from, to);
}

const isPlatform = STAMHOOFD.userMode === 'platform';
const organization = useRequiredOrganization();

const isOrgMember = computed(() => !isPlatform // in org mode, everyone is org member
    || cloned.value.filterOrganizations({}).some(o => o.id === organization.value.id)); // in platform mode, check if member is related to this org

const contactInfo = computed(() => isPlatform
    ? {
            contact: $t('%Zwz'),
            contactCan: $t('%ZuG'),
            role: $t('%ZwH'),
            alternative: $t('%ZxD'),
        }
    : {
            contact: $t('%Zvp', { org: organization.value.name }),
            contactCan: $t('%Zw9'),
            role: $t('%ZuN'),
            alternative: $t('%Zus', { org: organization.value.name }),
        });

const hasChanges = computed(() => {
    return cloned.value.isNew || patchContainsChanges(cloned.value.patch, cloned.value.member, { version: Version });
});

async function shouldNavigateAway() {
    if (!hasChanges.value && !loading.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
}

defineExpose({
    shouldNavigateAway,
});

</script>
