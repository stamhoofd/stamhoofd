<template>
    <div class="container" data-testid="tax-certificate-box">
        <Title v-bind="$attrs" :title="$t('%ZqD')">
            <template v-if="isAdmin && isFullAdmin && (member.needsTaxCertificateIfSevereDisability || severeDisability)" #right>
                <SevereDisabilityToggle v-model="severeDisability" :member="member" />
            </template>
        </Title>

        <STErrorsDefault :error-box="parentErrorBox" />
        <STErrorsDefault :error-box="errors.errorBox" />
        <MemberNRRInput v-if="isPropertyEnabled('nationalRegisterNumber')" :member="member" :validator="validator" />

        <template v-if="member.needsTaxCertificate && member.patchedMember.details.nationalRegisterNumber !== NationalRegisterNumberOptOut">
            <STInputBox v-if="coParenting || parents.length > 1" :title="$t('%ZsL')" class="max" error-fields="coParenting" :error-box="errors.errorBox" :parent-error-box="parentErrorBox">
                <STList>
                    <STListItem :selectable="true" element-name="label" class="right-stack left-center" data-testid="co-parenting-row">
                        <template #left>
                            <Checkbox v-model="coParenting" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%Zsc') }}
                        </h3>
                        <p class="style-description-small">
                            <I18nComponent :t="$t('%Zsk', {firstName: member.patchedMember.details.firstName})">
                                <template #button="{content}">
                                    <a class="inline-link" href="https://fin.belgium.be/nl/particulieren/belastingaangifte/persoonlijke-situatie/personen-ten-laste/kinderen" target="_blank">
                                        {{ content }}
                                    </a>
                                </template>
                            </I18nComponent>
                        </p>
                    </STListItem>
                </STList>
            </STInputBox>

            <STInputBox :title="parents.length === 1 ? $t('%Zsz', {firstName: parents[0].firstName}) : (coParenting ? $t('Rijksregisternummer co-ouders (schuldenaars)') : $t('Rijksregisternummer schuldenaar (ouder)'))" class="max" error-fields="debtor" :error-box="errors.errorBox" :parent-error-box="parentErrorBox">
                <p v-if="parents.length > 1 && !coParenting" class="style-description-small">
                    {{ $t('%ZsZ', {firstName: member.patchedMember.details.firstName}) }}
                </p>
                <STList>
                    <STListItem v-for="parent in parents" :key="parent.id" :selectable="true" element-name="label" class="right-stack left-center" data-testid="debtor-row">
                        <template v-if="parents.length > 1 && !(coParenting && parents.length === 2)" #left>
                            <Checkbox v-if="coParenting" :model-value="isParentSelected(parent)" @update:model-value="setParentSelected(parent, $event)" />
                            <Radio v-else :model-value="isParentSelected(parent)" :value="true" name="schuldenaar" @update:model-value="setParentSelected(parent, $event === true)" />
                        </template>

                        <h3 class="style-title-list">
                            {{ parent.firstName }} {{ parent.lastName }}
                        </h3>
                        <p v-if="parent.address" class="style-description-small">
                            {{ parent.address }}
                        </p>

                        <div v-if="isParentSelected(parent)">
                            <NRNInput :model-value="getParentNRN(parent)" title="" :placeholder="$t('%ZsY', {firstName: parent.firstName})" :required="isPropertyRequired('parents.nationalRegisterNumber')" :validator="errors.validator" data-testid="debtor-nrn-input" @update:model-value="setParentNRN(parent, $event)" />
                        </div>
                    </STListItem>
                </STList>
            </STInputBox>
        </template>

        <p v-if="!willMarkReviewed && reviewDate && isAdmin" class="style-description-small">
            {{ $t('%Zsw', {date: formatDate(reviewDate)}) }}. <button v-tooltip="$t('%fD')" type="button" class="inline-link" @click="clear">
                {{ $t('%fE') }}
            </button>.
        </p>
        <p v-if="!willMarkReviewed && !reviewDate && isAdmin && !member.isNew" class="style-description-small">
            {{ $t('%Zsu') }} <button v-if="canMarkReviewed" class="inline-link" type="button" @click="doMarkReviewed">
                {{ $t('%jC') }}
            </button>
        </p>
    </div>
</template>

<script setup lang="ts">
import type { PlatformMember } from '@stamhoofd/structures';
import { BooleanStatus, Parent, ParentType } from '@stamhoofd/structures';

import { useAppContext } from '#context/appContext.ts';
import { NationalRegisterNumberOptOut } from '@stamhoofd/structures';
import { computed, onMounted, ref } from 'vue';
import type { ErrorBox } from '../../../errors/ErrorBox';
import type { Validator } from '../../../errors/Validator';
import { useErrors } from '../../../errors/useErrors';

import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useValidation } from '#errors/useValidation.ts';
import { useAuth } from '#hooks/useAuth.ts';
import NRNInput from '#inputs/NRNInput.vue';
import Radio from '#inputs/Radio.vue';
import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import { SimpleError } from '@stamhoofd/common-errors';
import { usePresent } from '@stamhoofd/browser-navigation';
import MemberNRRInput from './MemberNRRInput.vue';
import SevereDisabilityToggle from './SevereDisabilityToggle.vue';
import Title from './Title.vue';
import { useIsPropertyEnabled, useIsPropertyRequired } from '#members/hooks/useIsPropertyRequired.ts';

defineOptions({
    inheritAttrs: false,
});
const props = defineProps<{
    member: PlatformMember;
    validator: Validator;
    parentErrorBox?: ErrorBox | null;
    willMarkReviewed?: boolean;
}>();

const errors = useErrors({ validator: props.validator });
const auth = useAuth();

const app = useAppContext();
const isAdmin = app === 'dashboard' || app === 'admin';
const isFullAdmin = auth.hasFullAccess();
const parents = computed(() => props.member.patchedMember.details.parents);
const reviewDate = computed(() => {
    return props.member.patchedMember.details.reviewTimes.getLastReview('taxCertificates');
});
const now = new Date();
const canMarkReviewed = computed(() => !reviewDate.value || reviewDate.value < now || reviewDate.value);
const isPropertyRequired = useIsPropertyRequired(computed(() => props.member));
const isPropertyEnabled = useIsPropertyEnabled(computed(() => props.member), true);

onMounted(() => {
    if (parents.value.length === 1 && !isAdmin) {
        setParentSelected(parents.value[0], true);
    }
});

const preferredParents = computed(() => {
    return parents.value.filter(p => p.type === ParentType.Father || p.type === ParentType.Mother || p.type === ParentType.Parent1 || p.type === ParentType.Parent2 || p.type === ParentType.Other);
});

const cachedCoParenting = ref(false);

const coParenting = computed({
    get: () => {
        return parents.value.filter(p => p.isMemberTaxDependent).length > 1 || cachedCoParenting.value;
    },
    set: (enabled: boolean) => {
        cachedCoParenting.value = enabled;
        if (enabled) {
            let c = parents.value.filter(p => p.isMemberTaxDependent).length;
            for (const parent of [...preferredParents.value, ...parents.value]) {
                if (c >= 2) {
                    break;
                }
                if (!parent.isMemberTaxDependent) {
                    props.member.patchParent(Parent.patch({
                        id: parent.id,
                        isMemberTaxDependent: true,
                    }));
                    c += 1;
                }
            }
            return;
        }

        for (const parent of parents.value.filter(p => p.isMemberTaxDependent).slice(1)) {
            props.member.patchParent(Parent.patch({
                id: parent.id,
                isMemberTaxDependent: false,
            }));
        }
    },
});

useValidation(props.validator, () => {
    if (props.member.patchedMember.details.nationalRegisterNumber === NationalRegisterNumberOptOut) {
        if (parents.value.filter(p => p.isMemberTaxDependent).length > 0) {
            for (const parent of parents.value) {
                props.member.patchParent(Parent.patch({
                    id: parent.id,
                    isMemberTaxDependent: false,
                }));
            }
        }
        return;
    }
    if (!props.member.needsTaxCertificate) {
        // Matches the template: the debtor question is not shown
        return;
    }
    if (parents.value.filter(p => p.isMemberTaxDependent).length === 0 && !isAdmin) {
        throw new SimpleError({
            code: 'invalid_field',
            field: 'debtor',
            message: $t('%Zt0'),
        });
    }

    if (parents.value.filter(p => p.isMemberTaxDependent).length > 2) {
        throw new SimpleError({
            code: 'invalid_field',
            field: 'debtor',
            message: $t('%ZsH'),
        });
    }

    if (coParenting.value && parents.value.filter(p => p.isMemberTaxDependent).length !== 2) {
        throw new SimpleError({
            code: 'invalid_field',
            field: 'debtor',
            message: $t('%Zsx'),
        });
    }

    for (const parent of parents.value) {
        if (parent.isMemberTaxDependent) {
            if (!parent.nationalRegisterNumber) {
                continue;
            }

            if (parent.nationalRegisterNumber === props.member.patchedMember.details.nationalRegisterNumber) {
                throw new SimpleError({
                    code: 'invalid_field',
                    field: 'debtor',
                    message: $t('%Zsa'),
                });
            }

            if (parents.value.find(p => p.id !== parent.id && p.isMemberTaxDependent && p.nationalRegisterNumber === parent.nationalRegisterNumber)) {
                throw new SimpleError({
                    code: 'invalid_field',
                    field: 'debtor',
                    message: $t('%ZsP'),
                });
            }
        }
    }
});

const severeDisability = computed({
    get: () => props.member.patchedMember.details.severeDisability?.value ?? false,
    set: severeDisability => props.member.addDetailsPatch({ severeDisability:
        BooleanStatus.create({
            value: severeDisability,
        }),
    }),
});

function isParentSelected(parent: Parent) {
    return parent.isMemberTaxDependent ?? false;
}
function setParentSelected(parent: Parent, selected: boolean) {
    if (selected === isParentSelected(parent)) {
        return;
    }
    if (coParenting.value) {
        props.member.patchParent(Parent.patch({
            id: parent.id,
            isMemberTaxDependent: !parent.isMemberTaxDependent,
        }));
    } else {
        for (const parent of parents.value) {
            props.member.patchParent(Parent.patch({
                id: parent.id,
                isMemberTaxDependent: false,
            }));
        }
        props.member.patchParent(Parent.patch({
            id: parent.id,
            isMemberTaxDependent: !parent.isMemberTaxDependent,
        }));
    }
}

function getParentNRN(parent: Parent) {
    return parent.nationalRegisterNumber;
}
function setParentNRN(parent: Parent, nationalRegisterNumber: string | null | typeof NationalRegisterNumberOptOut) {
    if (nationalRegisterNumber === getParentNRN(parent)) {
        return;
    }
    props.member.patchParent(Parent.patch({
        id: parent.id,
        nationalRegisterNumber: nationalRegisterNumber || null,
    }));
}

const present = usePresent();

async function editParent(parent: Parent) {
    await present({
        components: [
            AsyncComponent(() => import('./EditParentView.vue'), {
                member: props.member,
                parent,
                isNew: false,
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

function clear() {
    const times = props.member.patchedMember.details.reviewTimes.clone();
    times.removeReview('taxCertificates');
    props.member.addDetailsPatch({
        reviewTimes: times,
    });
}

function doMarkReviewed() {
    const times = props.member.patchedMember.details.reviewTimes.clone();
    times.markReviewed('taxCertificates');
    props.member.addDetailsPatch({
        reviewTimes: times,
    });
}

</script>
