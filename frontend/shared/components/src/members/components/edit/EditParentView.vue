<template>
    <SaveView :title="title" :loading="loading" :save-text="saveText" @save="save">
        <h1>
            {{ title }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />
        <div class="split-inputs">
            <div>
                <STInputBox v-if="canEditType" error-fields="type" :error-box="errors.errorBox" :title="$t(`%vC`)">
                    <Dropdown v-model="type" data-testid="parent-type-input">
                        <option v-for="t in parentTypes" :key="t" :value="t">
                            {{ formatParentType(t) }}
                        </option>
                    </Dropdown>
                </STInputBox>
                <p v-else class="style-description-small" data-testid="parent-type-differs">
                    {{ $t('%a9r') }}
                </p>

                <STInputBox error-fields="firstName,lastName" :error-box="errors.errorBox" :title="$t(`%1Os`)">
                    <div class="input-group">
                        <div>
                            <input v-model="firstName" class="input" type="text" autocomplete="given-name" :placeholder="$t(`%1MT`)">
                        </div>
                        <div>
                            <input v-model="lastName" class="input" type="text" autocomplete="family-name" :placeholder="$t(`%1MU`)">
                        </div>
                    </div>
                </STInputBox>

                <PhoneInput v-model="phone" :title="$t('%2k')" :validator="errors.validator" :placeholder="$t('%2j')" :required="app === 'registration'" />

                <EmailInput v-model="email" :required="app === 'registration'" :title="$t(`%1FK`) " :validator="errors.validator" :placeholder="$t(`%fc`)" :disabled="!canEditEmails">
                    <template v-if="canEditEmails" #right>
                        <button v-tooltip="$t('%fI')" class="button icon add gray" type="button" @click="addEmail" />
                    </template>
                </EmailInput>
                <EmailInput v-for="n in alternativeEmails.length" :key="n" :model-value="getEmail(n - 1)" :required="true" :title="$t(`%fR`) + ' ' + (alternativeEmails.length > 1 ? n : '') " :validator="errors.validator" :placeholder="$t(`%fc`)" :disabled="!canEditEmails" @update:model-value="setEmail(n - 1, $event ?? '')">
                    <template v-if="canEditEmails" #right>
                        <button class="button icon trash gray" type="button" @click="deleteEmail(n - 1)" />
                    </template>
                </EmailInput>

                <p v-if="email && member && app !== 'registration'" class="style-description-small">
                    <template v-if="alternativeEmails.length">
                        {{ $t('%15O', {firstName: member.patchedMember.firstName}) }}
                    </template><template v-else>
                        {{ $t('%15P', {firstName: member.patchedMember.firstName}) }}
                    </template>
                </p>
                <p v-else-if="firstName && email && member" class="style-description-small">
                    <template v-if="alternativeEmails.length">
                        {{ $t('{parentName} kan inloggen of registreren op één van de ingevoerde e-mailadressen en krijgt dan automatisch toegang tot de gegevens van {firstName} en het ledenportaal.', {parentName: firstName, firstName: member.patchedMember.firstName}) }}
                    </template><template v-else>
                        {{ $t('{parentName} kan inloggen of registreren op het ingevoerde e-mailadres en krijgt dan automatisch toegang tot de gegevens van {firstName} en het ledenportaal.', {parentName: firstName, firstName: member.patchedMember.firstName}) }}
                    </template>
                </p>

                <p v-if="alternativeEmails.length && member" class="style-description-small">
                    <template v-if="app !== 'registration'">
                        {{ $t('%fZ') }}
                    </template>
                    <template v-else>
                        {{ $t('%15S', {firstName}) }}
                    </template>
                </p>
            </div>

            <SelectionAddressInput v-model="address" :addresses="availableAddresses" :validator="errors.validator" :required="app === 'registration'" />
        </div>

        <template v-if="showNationalRegisterNumber">
            <NRNInput v-model="nationalRegisterNumber" :title="$t(`%wK`) + (isNRNRequiredForThisParent ? '' : ' (' + $t('%1GF') + ')')" :required="isNRNRequiredForThisParent && !isAllOptional" :required-message="nrnRequiredMessage" :validator="errors.validator" data-testid="national-register-number-input" />
            <p v-if="needsNationalRegisterNumber && nationalRegisterNumber !== NationalRegisterNumberOptOut" class="style-description-small">
                {{ $t('%fa') }}
            </p>
            <p v-else-if="needsNationalRegisterNumber && nationalRegisterNumber === NationalRegisterNumberOptOut" class="style-description-small">
                <I18nComponent :t="$t('%15N')">
                    <template #button="{content}">
                        <button class="inline-link" type="button" @click="nationalRegisterNumber = null">
                            {{ content }}
                        </button>
                    </template>
                </I18nComponent>
            </p>
        </template>
    </SaveView>
</template>

<script setup lang="ts">
import { usePatch } from '#hooks/usePatch.ts';
import { useIsAllOptional, useIsPropertyEnabled, useIsPropertyRequired } from '#members/hooks/useIsPropertyRequired.ts';
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { usePop } from '@stamhoofd/browser-navigation';
import I18nComponent from '@stamhoofd/frontend-i18n/I18nComponent';
import type { Address, Parent, ParentType, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { NationalRegisterNumberOptOut, ParentTypeHelper } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useAppContext } from '../../../context/appContext';
import { ErrorBox } from '../../../errors/ErrorBox';
import { useErrors } from '../../../errors/useErrors';
import Dropdown from '../../../inputs/Dropdown.vue';
import EmailInput from '../../../inputs/EmailInput.vue';
import NRNInput from '../../../inputs/NRNInput.vue';
import PhoneInput from '../../../inputs/PhoneInput.vue';
import SelectionAddressInput from '../../../inputs/SelectionAddressInput.vue';
import { CenteredMessage } from '../../../overlays/CenteredMessage';
import type { NavigationActions } from '../../../types/NavigationActions';
import { useNavigationActions } from '../../../types/NavigationActions';
import { useCanEditEmails } from '#members/composables/useCanEditEmails.ts';

const props = withDefaults(defineProps<{
    member?: PlatformMember | null;
    family?: PlatformFamily | null;
    parent: Parent;
    isNew: boolean;
    saveHandler?: ((navigate: NavigationActions) => Promise<void> | void) | null;
}>(), {
    member: null,
    family: null,
    saveHandler: null,
});

const family = props.family || props.member!.family;
const { patched, addPatch, hasChanges, patch } = usePatch(props.parent);
const errors = useErrors();
const pop = usePop();
const loading = ref(false);
const saveText = ref($t('%1Op'));
const app = useAppContext();
const parentTypes = ParentTypeHelper.getPublicTypes();
const title = computed(() => !props.isNew ? `${patched.value.firstName || $t('%14u')} bewerken` : $t('%fV'));
const navigate = useNavigationActions();

const canEditEmails = useCanEditEmails(props.member, props.parent);

// The type is stored per member: without a member, it can only be changed for the whole family when it is the same for every member
const canEditType = !!props.member || props.isNew || family.getSharedParentType(props.parent.id) !== null;

const relatedMembers = computed(() => {
    const base = family.getMembersForParent(props.parent);

    if (props.member && !base.find(m => m.id === props.member?.id)) {
        base.push(props.member);
    }
    return base;
});

const isPropertyRequired = useIsPropertyRequired(relatedMembers);
const isPropertyEnabled = useIsPropertyEnabled(relatedMembers, true);
const isAllOptional = useIsAllOptional(relatedMembers);

/**
 * Tax dependency is stored per member so we can only ask it when we know which member we are editing.
 */
const showTaxDependent = computed(() => isPropertyEnabled('parents.isMemberTaxDependent') && !!props.member);

/**
 * isMemberTaxDependent is stored per member, so read it from the member rather than from the parent object
 * we happen to hold: without a member that is one collapsed copy (PlatformFamily.parents keeps the
 * last member's), and with one the checkbox in this view is the live value.
 */
function isTaxDependentFor(member: PlatformMember) {
    if (props.member && member.id === props.member.id) {
        return patched.value.isMemberTaxDependent === true;
    }

    return member.patchedMember.details.parents.find(p => p.id === props.parent.id)?.isMemberTaxDependent === true;
}

const isNRNRequiredForThisParent = computed(() => {
    return relatedMembers.value.some(member => member.isPropertyRequired('parents.nationalRegisterNumber') && isTaxDependentFor(member));
});

const otherTaxDependentMemberNames = computed(() => {
    const names = relatedMembers.value
        .filter(member => (!props.member || member.id !== props.member.id)
            && member.isPropertyRequired('parents.nationalRegisterNumber')
            && isTaxDependentFor(member))
        .map(member => member.patchedMember.details.firstName);

    return Formatter.joinLastLimited(names, {
        separator: ', ',
        lastSeparator: ' ' + $t('%M1') + ' ',
        maxLength: 70,
        maxCount: 3,
    });
});

/**
 * Naming the other members only matters once leaving it empty is actually blocked, so it belongs
 * in the error rather than in a hint that sits there for everyone.
 */
const nrnRequiredMessage = computed(() => {
    if (!otherTaxDependentMemberNames.value) {
        return null;
    }

    return $t('%Zr8', { names: otherTaxDependentMemberNames.value });
});

const firstName = computed({
    get: () => patched.value.firstName,
    set: firstName => addPatch({ firstName }),
});

const lastName = computed({
    get: () => patched.value.lastName,
    set: lastName => addPatch({ lastName }),
});

const type = computed({
    get: () => patched.value.type,
    set: type => addPatch({ type }),
});

const phone = computed({
    get: () => patched.value.phone,
    set: phone => addPatch({ phone }),
});

const email = computed({
    get: () => patched.value.email,
    set: email => addPatch({ email }),
});

const address = computed({
    get: () => patched.value.address,
    set: address => addPatch({ address }),
});

const alternativeEmails = computed({
    get: () => patched.value.alternativeEmails,
    set: alternativeEmails => addPatch({
        alternativeEmails: alternativeEmails as any,
    }),
});

const nationalRegisterNumber = computed({
    get: () => patched.value.nationalRegisterNumber,
    set: nationalRegisterNumber => addPatch({ nationalRegisterNumber }),
});

const isMemberTaxDependent = computed({
    get: () => patched.value.isMemberTaxDependent,
    set: (isMemberTaxDependent) => {
        addPatch({ isMemberTaxDependent });
    },
});

/**
 * Correcting a number starts by clearing the field, so once it held a value it keeps its place
 * for the rest of the session instead of disappearing halfway through the edit.
 */
const hasHadNationalRegisterNumber = ref(!!props.parent.nationalRegisterNumber);

watch(nationalRegisterNumber, (value) => {
    if (value) {
        hasHadNationalRegisterNumber.value = true;
    }
});

onMounted(() => {
    if (isMemberTaxDependent.value && props.member && !props.member.needsTaxCertificate) {
        isMemberTaxDependent.value = false;
    }
});

const needsNationalRegisterNumber = computed(() => {
    if (!isPropertyEnabled('parents.nationalRegisterNumber')) {
        return false;
    }

    return showTaxDependent.value && !!isMemberTaxDependent.value;
});

/**
 * We only ask the national register number of the parent that has the member tax dependent.
 * An already stored value (or opt-out) stays visible so it can still be corrected.
 */
const showNationalRegisterNumber = computed(() => {
    if (hasHadNationalRegisterNumber.value) {
        return true;
    }

    return needsNationalRegisterNumber.value;
});

const availableAddresses = computed(() => {
    const list = family.addresses;

    return list;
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

function formatParentType(type: ParentType) {
    return ParentTypeHelper.getName(type);
}

async function save() {
    if (loading.value) {
        return;
    }
    loading.value = true;
    try {
        const se = new SimpleErrors();
        if (firstName.value.length < 2) {
            se.addError(new SimpleError({
                code: 'invalid_field',
                message: $t('%uH'),
                field: 'firstName',
            }));
        }
        if (lastName.value.length < 2) {
            se.addError(new SimpleError({
                code: 'invalid_field',
                message: $t('%104'),
                field: 'lastName',
            }));
        }

        if (nationalRegisterNumber.value && nationalRegisterNumber.value !== NationalRegisterNumberOptOut) {
            const otherParents = family.parents.filter(p => p.id !== props.parent.id && !p.isEqual(patched.value));

            if (relatedMembers.value) {
                for (const member of relatedMembers.value) {
                    if (member.patchedMember.details.nationalRegisterNumber === nationalRegisterNumber.value) {
                        se.addError(new SimpleError({
                            code: 'invalid_field',
                            message: $t('%156', { firstName: member.patchedMember.firstName }),
                            field: 'nationalRegisterNumber',
                        }));
                    }
                }
            }

            const parent = otherParents.find(p => p.nationalRegisterNumber === nationalRegisterNumber.value);
            if (parent) {
                se.addError(new SimpleError({
                    code: 'invalid_field',
                    message: $t('%157', { name: parent.name }),
                    field: 'nationalRegisterNumber',
                }));
            }
        }

        if (!await errors.validator.validate()) {
            se.throwIfNotEmpty();
            loading.value = false;
            return;
        }
        se.throwIfNotEmpty();

        const old = props.parent.address;
        const updated = patched.value.address;

        if (old !== null && updated !== null && old.toString() !== updated.toString()) {
            await modifyAddress(old, updated);
        }

        // Mark this parent as updated (not the same as reviewed, this helps merge duplicate parents correctly)
        addPatch({
            updatedAt: new Date(),
        });

        // Await patched.value to be updated
        await nextTick();

        if (props.member && props.isNew) {
            const minorMembers = family.members.filter(m => m.id !== props.member!.id && m.isPropertyEnabled('parents'));

            if (minorMembers.length > 0 && !await CenteredMessage.confirm({
                title: $t('%10D'),
                confirmText: $t('%101'),
                description: $t('%158', { memberNames: Formatter.joinLast(minorMembers.map(m => m.member.firstName), ', ', ' ' + $t('%M1') + ' ') }),
                cancelText: $t('%zT'),
                destructive: false,
            })) {
                props.member.addParent(patched.value);
            } else {
                props.member.addParent(patched.value);

                // isMemberTaxDependent is stored per member so it is never copied to the other family members
                const familyParent = patched.value.clone();
                familyParent.isMemberTaxDependent = null;

                for (const member of minorMembers) {
                    member.addParent(familyParent);
                }
            }
        } else {
            if (props.member) {
                props.member.patchParent(patch.value);
            } else if (props.family) {
                props.family.patchParent(patch.value);
            }
        }

        if (props.saveHandler) {
            await props.saveHandler(navigate);
        } else {
            await pop({ force: true });
        }
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    loading.value = false;
}

async function modifyAddress(from: Address, to: Address) {
    // todo: Check if we find this address in other places...
    const occurrences = family.getAddressOccurrences(from, { parentId: patched.value.id });

    if (occurrences.length === 0) {
        return;
    }

    if (!await CenteredMessage.confirm({
        title: $t('%zP'),
        confirmText: $t('%zQ'),
        description: $t('%159', { from: from.shortString(), to: to.shortString(), names: Formatter.joinLast(occurrences, ', ', ' ' + $t('%M1') + ' ') }),
        cancelText: $t('%zT'),
        destructive: false,
    })) {
        return;
    }

    family.updateAddress(from, to);
}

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
