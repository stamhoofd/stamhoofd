<template>
    <div class="container" data-op-ignore data-lpignore="true" data-bwignore="true" data-form-type="other">
        <Title v-bind="$attrs" :title="title" />

        <STErrorsDefault :error-box="parentErrorBox" />
        <STErrorsDefault :error-box="errors.errorBox" />
        <div class="split-inputs">
            <div>
                <PersonNameInput v-model:first-name="firstName" v-model:last-name="lastName" v-model:picture="profilePicture" :error-box="errors.errorBox" :title="$t(`%1Os`)" :validator="validator" />

                <template v-if="showNickname">
                    <STInputBox error-fields="nickname" :error-box="errors.errorBox" :title="$t('Bijnaam (optioneel)')">
                        <STInput v-model="nickname" :label="$t('Bijnaam')" autocomplete="off" :placeholder="member.patchedMember.details.firstName" data-testid="member-nickname-input" />
                    </STInputBox>
                    <p class="style-description-small">
                        {{ $t('Andere leden zien deze naam in plaats van de voornaam, bijvoorbeeld bij aanwezigheden. Initialen mogen ook.') }}
                    </p>
                </template>

                <BirthDayInput v-if="isPropertyEnabled('birthDay') || birthDay" v-model="birthDay" :title="isPropertyRequired('birthDay', true) ? $t(`%17w`) : $t(`%fN`)" :validator="validator" :required="isPropertyRequired('birthDay')">
                    <template v-if="!trackingYear && isAdmin" #right>
                        <button class="button icon more-horizontal small gray" type="button" @click="showBirthDayMenu" />
                    </template>
                </BirthDayInput>

                <template v-if="isAdmin && trackingYear">
                    <TrackingYearInput v-model="trackingYear" :required="false" :validator="validator">
                        <template #right>
                            <button v-tooltip="$t('%fH')" class="button icon trash small gray" type="button" @click="deleteTrackingYear" />
                        </template>
                    </TrackingYearInput>
                    <p class="style-description-small">
                        {{ $t('%7x') }}
                    </p>
                </template>

                <STInputBox v-if="isPropertyEnabled('gender') || gender !== Gender.Other" error-fields="gender" :error-box="errors.errorBox" :title="$t(`%fO`)">
                    <RadioGroup>
                        <Radio v-model="gender" :value="Gender.Male" autocomplete="sex" name="sex">
                            {{ $t('%XK') }}
                        </Radio>
                        <Radio v-model="gender" :value="Gender.Female" autocomplete="sex" name="sex">
                            {{ $t('%XM') }}
                        </Radio>
                        <Radio v-model="gender" :value="Gender.Other" autocomplete="sex" name="sex">
                            {{ $t('%1JG') }}
                        </Radio>
                    </RadioGroup>
                </STInputBox>

                <STList v-if="showVisibility && showInAttendances !== null">
                    <STCheckboxListItem v-model="showInAttendances" :title="$t('Andere leden zien of {name} naar activiteiten komt', { name: member.patchedMember.details.publicName })" :description="canAllowVisibility ? $t('Met de naam {name} en het antwoord. Anders is {name} anoniem.', { name: member.patchedMember.details.publicName }) : $t('Enkel het lid of de ouders kunnen dit opnieuw aanzetten.')" data-testid="member-show-in-attendances" />
                    <STCheckboxListItem v-if="canAllowVisibility && showInAttendances && member.patchedMember.details.profilePicture" v-model="showPicture" :title="$t('Toon ook de profielfoto')" :description="$t('Anders zien andere leden enkel de initialen.')" data-testid="member-show-picture" />
                </STList>

                <STInputBox v-if="canEditMemberNumber" error-fields="details.memberNumber" :error-box="errors.errorBox" :title="$t('%19j')">
                    <input v-model.trim="memberNumber" class="input" data-testid="member-number-input" type="text" autocomplete="off" :placeholder="$t('%a34')">
                </STInputBox>

                <template v-if="!member.isNew">
                    <PhoneInput v-if="isPropertyEnabled('phone') || phone" v-model="phone" error-fields="phone" :error-box="errors.errorBox" :title="$t('%2k') + lidSuffix " :validator="validator" :required="isPropertyRequired('phone')" :placeholder="isPropertyRequired('phone', true) ? $t(`%fP`): $t(`%fQ`)" />
                    <EmailInput v-if="(isPropertyEnabled('emailAddress') || email) && (!isPropertyEnabled('birthDay') || birthDay)" v-model="email" :required="isPropertyRequired('emailAddress')" :title="$t(`%1FK`) + lidSuffix " :placeholder="isPropertyRequired('emailAddress', true) ? $t(`%fP`): $t(`%fQ`)" :validator="validator" :disabled="!canEditEmails">
                        <template v-if="canEditEmails" #right>
                            <button v-tooltip="$t('%fI')" class="button icon add small gray" type="button" @click="addEmail" />
                        </template>
                    </EmailInput>
                    <EmailInput v-for="n in alternativeEmails.length" :key="n" :model-value="getEmail(n - 1)" :required="true" :title="$t(`%fR`) + ' ' + (alternativeEmails.length > 1 ? n : '') " :placeholder="$t(`%fP`)" :validator="validator" :disabled="!canEditEmails" @update:model-value="setEmail(n - 1, $event ?? '')">
                        <template v-if="canEditEmails" #right>
                            <button class="button icon trash small gray" type="button" @click="deleteEmail(n - 1)" />
                        </template>
                    </EmailInput>
                    <p
                        v-if="(isPropertyEnabled('emailAddress') || email)"
                        class="style-description-small"
                    >
                        {{ isPropertyRequired('emailAddress', true)
                            ? $t('%ZsN', {firstName: member.patchedMember.firstName})
                            : $t('%ZsS', {firstName: member.patchedMember.firstName}) }}
                    </p>
                </template>
            </div>

            <div v-if="!member.isNew">
                <SelectionAddressInput v-if="address || isPropertyEnabled('address')" v-model="address" :addresses="availableAddresses" :required="isPropertyRequired('address')" :title="$t(`%Cn`) + lidSuffix + (isPropertyRequired('address', true) ? '' : ' ' + $t(`%br`))" :validator="validator" />

                <STInputBox v-if="isAdmin && !member.isNew && showLanguage" error-fields="language" :error-box="errors.errorBox" :title="$t('%14T')">
                    <Dropdown v-model="language">
                        <option :value="null">
                            {{ $t('%Zni') }}
                        </option>
                        <option v-for="l in availableLanguages" :key="l" :value="l">
                            {{ LanguageHelper.getNativeName(l) }}
                        </option>
                    </Dropdown>
                </STInputBox>
                <p v-if="isAdmin && !member.isNew && showLanguage" class="style-description-small">
                    {{ $t('%Znn') }}
                </p>
            </div>
        </div>

        <MemberNRRInput v-if="!member.isNew && (nationalRegisterNumber || isPropertyEnabled('nationalRegisterNumber')) && !isPropertyEnabled('taxCertificates')" :member="member" :validator="validator" />

        <p v-if="!willMarkReviewed && reviewDate && isAdmin" class="style-description-small">
            {{ $t('%1NN', {date: formatDate(reviewDate)}) }}. <button v-tooltip="$t('%fD')" type="button" class="inline-link" @click="clear">
                {{ $t('%fE') }}
            </button>.
        </p>
        <p v-if="!willMarkReviewed && !reviewDate && isAdmin && !member.isNew" class="style-description-small">
            {{ $t('%1NO') }} <button v-if="canMarkReviewed" class="inline-link" type="button" @click="doMarkReviewed">
                {{ $t('%jC') }}
            </button>
        </p>
    </div>
</template>

<script setup lang="ts">
import { useFeatureFlag } from '#hooks/useFeatureFlag.ts';
import { useUser } from '#hooks/useUser.ts';
import { useShowMemberLanguage } from '#members/hooks/useShowMemberLanguage.ts';
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import type { PlatformMember } from '@stamhoofd/structures';
import { BooleanStatus, Gender, LanguageHelper } from '@stamhoofd/structures';
import { getFamilyPictureConsent, ProfilePictureConsent } from '@stamhoofd/structures/members/ProfilePictureConsent.js';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { useHasNickname } from '../../hooks/useHasNickname';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import { computed } from 'vue';
import { useAppContext } from '../../../context/appContext';
import { ErrorBox } from '../../../errors/ErrorBox';
import type { Validator } from '../../../errors/Validator';
import { useErrors } from '../../../errors/useErrors';
import { useValidation } from '../../../errors/useValidation';
import BirthDayInput from '../../../inputs/BirthDayInput.vue';
import Dropdown from '../../../inputs/Dropdown.vue';
import EmailInput from '../../../inputs/EmailInput.vue';
import PersonNameInput from '../../../inputs/PersonNameInput.vue';
import PhoneInput from '../../../inputs/PhoneInput.vue';
import RadioGroup from '../../../inputs/RadioGroup.vue';
import SelectionAddressInput from '../../../inputs/SelectionAddressInput.vue';
import TrackingYearInput from '../../../inputs/TrackingYearInput.vue';
import { ContextMenu, ContextMenuItem } from '../../../overlays/ContextMenu';
import { useIsPropertyEnabled, useIsPropertyRequired } from '../../hooks/useIsPropertyRequired';
import MemberNRRInput from './MemberNRRInput.vue';
import Title from './Title.vue';
import { useCanEditEmails } from '#members/composables/useCanEditEmails.ts';

defineOptions({
    inheritAttrs: false,
});

const props = withDefaults(defineProps<{
    member: PlatformMember;
    validator: Validator;
    parentErrorBox?: ErrorBox | null;
    willMarkReviewed?: boolean;
}>(), {
    willMarkReviewed: false,
    parentErrorBox: null,
});

const isPropertyRequired = useIsPropertyRequired(computed(() => props.member));
const isPropertyEnabled = useIsPropertyEnabled(computed(() => props.member), true);
const errors = useErrors({ validator: props.validator });
const app = useAppContext();
const isAdmin = app === 'dashboard' || app === 'admin';
const showLanguage = useShowMemberLanguage(computed(() => props.member));
const availableLanguages = I18nController.shared.availableLanguages;
const canEditEmails = useCanEditEmails(props.member);
const user = useUser();
const getFeatureFlag = useFeatureFlag();
const canEditMemberNumber = computed(() => isAdmin && getFeatureFlag('edit-member-number'));

const showProfilePicture = computed(() => !props.member.isNew && getFeatureFlag(profilePictureFeatureFlag));

const profilePicture = computed({
    get: () => showProfilePicture.value ? props.member.patchedMember.details.profilePicture : undefined,
    set: profilePicture => props.member.addDetailsPatch({ profilePicture }),
});

const hasNickname = useHasNickname(() => props.member);
const showNickname = computed(() => !props.member.isNew && hasNickname.value);

const nickname = computed({
    get: () => props.member.patchedMember.details.nickname ?? '',
    set: (nickname: string) => props.member.addDetailsPatch({ nickname: nickname || null }),
});

/** Null until someone was asked, together with the first answer for an activity */
const showInAttendances = computed({
    get: () => props.member.patchedMember.details.showInAttendances?.value ?? null,
    set: (value: boolean | null) => {
        props.member.addDetailsPatch({ showInAttendances: BooleanStatus.create({ value: !!value }) });
        if (value && canAllowVisibility && !showPicture.value) {
            // The checkbox for the picture is now visible and off, so that is their choice
            showPicture.value = false;
        }
    },
});

/** Administrators can only make a member anonymous */
const canAllowVisibility = !isAdmin && !user.value?.impersonatedBy;
const showVisibility = computed(() => showNickname.value
    && (canAllowVisibility ? showInAttendances.value !== null : !!props.member.member.details.showInAttendances?.value));

const showPicture = computed({
    get: () => getFamilyPictureConsent(props.member.patchedMember.details, props.member.member.details.profilePicture) ?? false,
    set: (value: boolean) => {
        const picture = props.member.patchedMember.details.profilePicture;
        if (picture) {
            props.member.addDetailsPatch({ profilePictureConsent: ProfilePictureConsent.create({ pictureId: picture.id, value }) });
        }
    },
});

const memberNumber = computed({
    get: () => props.member.patchedMember.details.memberNumber ?? '',
    set: (value: string) => props.member.addDetailsPatch({ memberNumber: value || null }),
});

const language = computed({
    get: () => props.member.patchedMember.details.language,
    set: language => props.member.addDetailsPatch({ language }),
});

const title = computed(() => {
    if (props.member.isNew) {
        return $t('%103');
    }
    return $t('%Lb');
});

useValidation(errors.validator, () => {
    const se = new SimpleErrors();
    if (firstName.value.trim().length < 2) {
        se.addError(new SimpleError({
            code: 'invalid_field',
            message: $t('%uH'),
            field: 'firstName',
        }));
    }
    if (lastName.value.trim().length < 2) {
        se.addError(new SimpleError({
            code: 'invalid_field',
            message: $t('%104'),
            field: 'lastName',
        }));
    }

    if (phone.value) {
        // Check if duplicate
        const clone = props.member.patchedMember.details.clone();
        clone.cleanData();
        if (clone.phone === null) {
            if (isPropertyRequired('phone')) {
                se.addError(new SimpleError({
                    code: 'invalid_field',
                    message: $t('%153', { firstName: props.member.patchedMember.details.firstName }),
                    field: 'phone',
                }));
            } else {
                se.addError(new SimpleError({
                    code: 'invalid_field',
                    message: $t('%1NP', { firstName: props.member.patchedMember.details.firstName }),
                    field: 'phone',
                }));
            }
        }
    }

    if (email.value) {
        // Check if duplicate
        const clone = props.member.patchedMember.details.clone();
        clone.cleanData();
        if (clone.email === null) {
            se.addError(new SimpleError({
                code: 'invalid_field',
                message: $t('%154', { firstName: props.member.patchedMember.details.firstName }),
                field: 'email',
            }));
        }
    }

    if (se.errors.length > 0) {
        errors.errorBox = new ErrorBox(se);
        return false;
    }
    errors.errorBox = null;

    return true;
});

const lidSuffix = computed(() => {
    if (firstName.value.length < 2) {
        if (props.member.patchedMember.details.defaultAge < 24) {
            return ' ' + $t('%105');
        }
        return '';
    }
    if (props.member.patchedMember.details.defaultAge < 24) {
        return ' ' + $t('%155', { name: firstName.value });
    }
    return '';
});

const firstName = computed({
    get: () => props.member.patchedMember.details.firstName,
    set: firstName => props.member.addDetailsPatch({ firstName }),
});

const lastName = computed({
    get: () => props.member.patchedMember.details.lastName,
    set: lastName => props.member.addDetailsPatch({ lastName }),
});

const nationalRegisterNumber = computed({
    get: () => props.member.patchedMember.details.nationalRegisterNumber,
    set: nationalRegisterNumber => props.member.addDetailsPatch({ nationalRegisterNumber }),
});

const birthDay = computed({
    get: () => props.member.patchedMember.details.birthDay,
    set: birthDay => props.member.addDetailsPatch({ birthDay }),
});

const trackingYear = computed({
    get: () => props.member.patchedMember.details.trackingYear,
    set: trackingYear => props.member.addDetailsPatch({ trackingYear }),
});

const gender = computed({
    get: () => props.member.patchedMember.details.gender,
    set: gender => props.member.addDetailsPatch({ gender }),
});

const address = computed({
    get: () => props.member.patchedMember.details.address,
    set: address => props.member.addDetailsPatch({ address }),
});

const email = computed({
    get: () => props.member.patchedMember.details.email,
    set: email => props.member.addDetailsPatch({ email }),
});

const phone = computed({
    get: () => props.member.patchedMember.details.phone,
    set: phone => props.member.addDetailsPatch({ phone }),
});

const alternativeEmails = computed({
    get: () => props.member.patchedMember.details.alternativeEmails,
    set: alternativeEmails => props.member.addDetailsPatch({
        alternativeEmails: alternativeEmails as any,
    }),
});

const availableAddresses = computed(() => {
    return props.member.family.getAddressesWithoutPatches({ memberId: props.member.id });
});

function deleteEmail(n: number) {
    const newEmails = [...alternativeEmails.value];
    newEmails.splice(n, 1);
    alternativeEmails.value = newEmails;
}

function addEmail() {
    alternativeEmails.value = [...alternativeEmails.value, ''];
}

function getEmail(index: number) {
    return alternativeEmails.value[index] ?? '';
}

function setEmail(index: number, value: string) {
    const newEmails = [...alternativeEmails.value];
    newEmails[index] = value;
    alternativeEmails.value = newEmails;
}

async function showBirthDayMenu(event: MouseEvent) {
    const menu = new ContextMenu([
        [new ContextMenuItem({
            name: $t('%106'),
            action: () => addTrackingYear(),
        })],
    ]);

    await menu.show({
        button: event.currentTarget as HTMLElement,
    });
}

function addTrackingYear() {
    trackingYear.value = (birthDay.value ?? new Date()).getFullYear();
}

function deleteTrackingYear() {
    trackingYear.value = null;
}

const reviewDate = computed(() => {
    return props.member.patchedMember.details.reviewTimes.getLastReview('details');
});
const now = new Date();

const canMarkReviewed = computed(() => !reviewDate.value || reviewDate.value < now || reviewDate.value);

function clear() {
    const times = props.member.patchedMember.details.reviewTimes.clone();
    times.removeReview('details');
    props.member.addDetailsPatch({
        reviewTimes: times,
    });
}

function doMarkReviewed() {
    const times = props.member.patchedMember.details.reviewTimes.clone();
    times.markReviewed('details');
    props.member.addDetailsPatch({
        reviewTimes: times,
    });
}
</script>
