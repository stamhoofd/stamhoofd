<template>
    <SaveView :title="title" :disabled="!hasChanges && !isNew" @save="save" v-on="deleteHandler ? { delete: deleteMe } : {}">
        <STTitle>{{ title }}</STTitle>
        <p v-if="isNew">
            {{ stakeholders === 'directors-and-owners' ? $t('Stripe heeft deze gegevens van elke bestuurder en eigenaar nodig.') : $t('Stripe heeft deze gegevens van elke bestuurder nodig.') }}
        </p>

        <STSplitInputs>
            <STInputBox :label="$t('%1MT')" :error="firstNameError">
                <template #default="{ id, describedBy }">
                    <STInput :id="id" :model-value="patched.firstName" :aria-describedby="describedBy" autocomplete="given-name" data-testid="first-name" @update:model-value="addPatch({ firstName: $event })" />
                </template>
            </STInputBox>
            <STInputBox :label="$t('%1MU')" :error="lastNameError">
                <template #default="{ id, describedBy }">
                    <STInput :id="id" :model-value="patched.lastName" :aria-describedby="describedBy" autocomplete="family-name" data-testid="last-name" @update:model-value="addPatch({ lastName: $event })" />
                </template>
            </STInputBox>
        </STSplitInputs>

        <BirthDayInput :model-value="patched.birthDay" :title="$t('%17w')" :required="true" :validator="errors.validator" @update:model-value="addPatch({ birthDay: $event })" />
        <STSplitInputs>
            <EmailInput :model-value="patched.email" :title="$t('%1FK')" nullable :validator="errors.validator" @update:model-value="addPatch({ email: $event })" />
            <PhoneInput :model-value="patched.phone" :title="$t('%wD')" :placeholder="person.isRepresentative ? $t('%2k') : $t('%14p')" :required="person.isRepresentative" nullable :validator="errors.validator" @update:model-value="addPatch({ phone: $event })" />
        </STSplitInputs>
        <AddressInput :model-value="patched.address" :title="$t('Thuisadres')" nullable :validator="errors.validator" @update:model-value="addPatch({ address: $event })" />
        <STMessageBox v-if="hasOrganizationAddress" variant="warning" data-testid="organization-address-warning">
            {{ $t('Dit is het adres van je organisatie. Vul dit enkel in als deze persoon daar ook echt woont. Anders kan Stripe fraude vermoeden en extra controles uitvoeren.') }}
        </STMessageBox>

        <template v-if="stakeholders !== 'one-person'">
            <STInputBox :label="$t('Functie')">
                <STDropdown :model-value="patched.title" :options="jobTitles" :label="$t('Functie')" data-testid="job-title" @update:model-value="setJobTitle" />
            </STInputBox>
            <STList v-if="stakeholders === 'directors-and-owners'">
                <STCheckboxListItem :model-value="patched.isOwner" :disabled="patched.title === null" :title="$t('Eigenaar')" :description="$t('Bezit minstens 25% van het bedrijf.')" data-testid="is-owner" @update:model-value="addPatch({ isOwner: $event })" />
            </STList>
        </template>

        <STButtonBar v-if="isDevelopment" size="small">
            <STButton variant="outline" size="small" icon="user" data-testid="stripe-test-person" @click="saveTestPerson">
                Testpersoon invullen en opslaan
            </STButton>
        </STButtonBar>
    </SaveView>
</template>

<script lang="ts" setup>
import { usePop } from '@stamhoofd/browser-navigation';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { usePatch } from '@stamhoofd/components/hooks/usePatch';
import AddressInput from '@stamhoofd/components/inputs/AddressInput.vue';
import BirthDayInput from '@stamhoofd/components/inputs/BirthDayInput.vue';
import EmailInput from '@stamhoofd/components/inputs/EmailInput.vue';
import PhoneInput from '@stamhoofd/components/inputs/PhoneInput.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage';
import { Address } from '@stamhoofd/structures';
import type { CompanyStakeholders } from '@stamhoofd/structures/CompanyLegalForm.js';
import type { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { Country } from '@stamhoofd/types/Country';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STSplitInputs from '@stamhoofd/ui/layout/STSplitInputs.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref, watch } from 'vue';

const props = defineProps<{
    person: StripePerson;
    isNew: boolean;
    stakeholders: CompanyStakeholders;
    /** Often filled in by mistake instead of the home address. */
    organizationAddresses: Address[];
    saveHandler: (person: StripePerson) => void;
    /** Null when this person can't be removed. */
    deleteHandler: (() => void) | null;
}>();

const title = props.isNew ? $t('Persoon toevoegen') : $t('Persoon bewerken');
const { patched, hasChanges, addPatch } = usePatch(props.person);
const errors = useErrors();
const pop = usePop();

const hasOrganizationAddress = computed(() => props.organizationAddresses.some(a => patched.value.address?.equals(a)));

const firstNameError = ref<string | undefined>();
const lastNameError = ref<string | undefined>();
const jobTitles: DropdownOption<string | null>[] = [
    ...[$t('Voorzitter'), $t('Secretaris'), $t('Penningmeester'), $t('Bestuurder')].map(value => ({ value, label: value })),
    // Only a company has owners who are not a director
    ...(props.stakeholders === 'directors-and-owners' ? [{ value: null, label: $t('Geen bestuurder') }] : []),
];

function setJobTitle(title: string | null) {
    // Stripe only has to know somebody who isn't a director when they own a part of the company
    addPatch(title === null ? { title, isOwner: true } : { title });
}

watch(patched, () => {
    firstNameError.value = undefined;
    lastNameError.value = undefined;
});

async function save() {
    // Before our own errors: validation can still change the patch
    const isValid = await errors.validator.validate();
    const { firstName, lastName } = patched.value;

    firstNameError.value = firstName.trim() ? undefined : $t('Vul de voornaam in');
    lastNameError.value = lastName.trim() ? undefined : $t('Vul de achternaam in');
    if (!isValid || firstNameError.value || lastNameError.value) {
        return;
    }

    props.saveHandler(patched.value);
    await pop({ force: true });
}

const isDevelopment = STAMHOOFD.environment === 'development';

/**
 * With a birthday and address that pass the identity check in the test environment of Stripe. Saved right away,
 * because our inputs don't accept them.
 */
async function saveTestPerson() {
    const { firstName, lastName, email, phone } = patched.value;
    addPatch({
        firstName: firstName || 'Test',
        lastName: lastName || 'Persoon',
        birthDay: new Date(1901, 0, 1, 12),
        email: email ?? 'test@example.com',
        phone: phone ?? '+32 470 12 34 56',
        address: Address.create({ street: 'address_full_match', number: '', postalCode: '9000', city: 'Gent', country: Country.Belgium }),
    });
    props.saveHandler(patched.value);
    await pop({ force: true });
}

async function deleteMe() {
    if (!await CenteredMessage.confirm({ title: $t('{name} verwijderen?', { name: patched.value.name }), confirmText: $t('%55') })) {
        return;
    }
    props.deleteHandler?.();
    await pop({ force: true });
}

const shouldNavigateAway = async () => {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({ title: $t('%A0'), confirmText: $t('%4X') });
};

defineExpose({
    shouldNavigateAway,
});
</script>
