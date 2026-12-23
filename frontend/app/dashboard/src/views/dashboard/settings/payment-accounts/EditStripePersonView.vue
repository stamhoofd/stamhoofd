<template>
    <SaveView :title="title" :disabled="!hasChanges && !isNew" @save="save" v-on="deleteHandler ? { delete: deleteMe } : {}">
        <STTitle>{{ title }}</STTitle>
        <p v-if="person.isRepresentative && stakeholders !== 'one-person'">
            {{ $t('Deze persoon rondt de registratie bij Stripe af en toont daar een identiteitsbewijs.') }}
        </p>
        <p v-else-if="isNew">
            {{ $t('Stripe heeft dit van elke persoon nodig. Weet je nog niet alles? Voeg deze persoon dan later toe bij Stripe.') }}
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
            <PhoneInput :model-value="patched.phone" :title="$t('%wD')" :placeholder="requirements.needsPhone ? $t('%R') : $t('%14p')" :required="requirements.needsPhone" nullable :validator="errors.validator" @update:model-value="addPatch({ phone: $event })" />
        </STSplitInputs>
        <AddressInput :model-value="patched.address" :title="$t('Thuisadres')" nullable :validator="errors.validator" @update:model-value="addPatch({ address: $event })" />
        <STMessageBox v-if="hasOrganizationAddress" variant="warning" data-testid="organization-address-warning">
            {{ $t('Dit is het adres van je organisatie. Vul dit enkel in als deze persoon daar ook echt woont. Anders kan Stripe fraude vermoeden en extra controles uitvoeren.') }}
        </STMessageBox>

        <template v-if="stakeholders !== 'one-person'">
            <STSeparator />
            <STTitle :level="2">
                {{ $t('Rol') }}
            </STTitle>
            <STInputBox :label="$t('Functie')" :error="titleError">
                <template #default="{ id, describedBy }">
                    <STInput :id="id" :model-value="patched.title ?? ''" :aria-describedby="describedBy" :placeholder="requirements.needsTitle ? $t('Bv. voorzitter') : $t('%14p')" autocomplete="organization-title" data-testid="job-title" @update:model-value="addPatch({ title: $event || null })" />
                </template>
            </STInputBox>
            <STMessageBox v-if="roleError" variant="error">
                {{ roleError }}
            </STMessageBox>
            <STList v-if="stakeholders !== 'only-directors' || !person.isRepresentative">
                <STCheckboxListItem v-if="stakeholders !== 'only-directors'" :model-value="patched.isDirector" :title="$t('Bestuurder')" :description="$t('Staat officieel geregistreerd als bestuurder.')" data-testid="is-director" @update:model-value="addPatch({ isDirector: $event })" />
                <STCheckboxListItem v-if="stakeholders === 'directors-and-owners'" :model-value="patched.isOwner" :title="$t('Eigenaar')" :description="$t('Bezit minstens 25% van het bedrijf.')" data-testid="is-owner" @update:model-value="addPatch({ isOwner: $event })" />
                <STCheckboxListItem v-if="!person.isRepresentative" :model-value="patched.isRepresentative" :title="$t('Vertegenwoordiger')" :description="$t('Rondt de registratie bij Stripe af en toont daar een identiteitsbewijs. Er is maar één vertegenwoordiger: dit vervangt de huidige.')" data-testid="is-representative" @update:model-value="addPatch({ isRepresentative: $event })" />
            </STList>
        </template>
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
import type { Address } from '@stamhoofd/structures';
import type { CompanyStakeholders } from '@stamhoofd/structures/CompanyLegalForm.js';
import type { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STSplitInputs from '@stamhoofd/ui/layout/STSplitInputs.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref, watch } from 'vue';
import { getStripePersonRequirements } from './getStripePersonRequirements';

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
const titleError = ref<string | undefined>();
const roleError = ref<string | undefined>();
const requirements = computed(() => getStripePersonRequirements(patched.value, props.stakeholders));

watch(patched, () => {
    firstNameError.value = undefined;
    lastNameError.value = undefined;
    titleError.value = undefined;
    roleError.value = undefined;
});

async function save() {
    // Before our own errors: validation can still change the patch
    const isValid = await errors.validator.validate();
    const { firstName, lastName, title: jobTitle, isDirector, isOwner, isRepresentative } = patched.value;

    firstNameError.value = firstName.trim() ? undefined : $t('Vul de voornaam in');
    lastNameError.value = lastName.trim() ? undefined : $t('Vul de achternaam in');
    titleError.value = !requirements.value.needsTitle || jobTitle?.trim() ? undefined : $t('Vul de functie in');
    roleError.value = isDirector || isOwner || isRepresentative ? undefined : $t('Duid minstens één rol aan');
    if (!isValid || firstNameError.value || lastNameError.value || titleError.value || roleError.value) {
        return;
    }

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
