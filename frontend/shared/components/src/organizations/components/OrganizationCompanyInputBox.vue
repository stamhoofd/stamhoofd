<template>
    <STSplitInputs>
        <LegalFormInput v-model="legalForm" :country="country" :error="legalFormError" include-unregistered />
        <div v-if="isRegistered" @input="onTypeNumber">
            <CompanyNumberInput v-model="companyNumber" :country="country" :validator="validator" :placeholder="isNetherlands ? $t('%aHv') : undefined" strict>
                <template #right>
                    <STSecondaryText v-if="isLoading" loading role="status" :label="$t('%aHf')" />
                    <STSecondaryText v-else-if="registeredCompany?.hasVATNumber" icon="success" variant="success" role="status" :label="$t('%1CK')" />
                </template>
            </CompanyNumberInput>
        </div>
    </STSplitInputs>

    <RegisteredCompanyBox v-if="registeredCompany !== undefined" :registered-company="registeredCompany" :is-different="differences.length > 0" @fill-in="fillIn" />

    <template v-if="areDetailsVisible">
        <STSplitInputs>
            <STInputBox :title="isRegistered ? $t('%1JI') : $t('%1PW')" error-fields="companyName" :error-box="errors.errorBox">
                <STInput v-model="name" :placeholder="$t('%aS2')" autocomplete="organization" />
            </STInputBox>
            <div v-if="isRegistered && isNetherlands">
                <VATNumberInput v-model="VATNumber" :country="country" :validator="validator" :required="false" :title="$t('%1CK')" />
                <STSecondaryText class="field-description" :label="$t('Enkel verplicht voor wie BTW-plichtig is')" />
            </div>
        </STSplitInputs>

        <STSplitInputs>
            <div>
                <AddressInput v-model="address" :required="true" :title="isRegistered ? (isNetherlands ? $t('%aPP') : $t('%gR')) : $t('%Cn')" :validator="validator" />
            </div>
            <EmailInput v-model="administrationEmail" :validator="validator" :required="false" :title="$t('%gS')" :placeholder="$t('%14p')" />
        </STSplitInputs>

        <CustomPeppolEndpointInput :company="company" :error-box="errors.errorBox" @patch:company="addPatch" />
    </template>
    <STSplitInputs v-else>
        <STInputBox :title="$t('%Cp')">
            <CountryInput v-model="selectedCountry" />
        </STInputBox>
    </STSplitInputs>
</template>

<script setup lang="ts">
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useValidation } from '#errors/useValidation.ts';
import type { Validator } from '#errors/Validator.ts';
import { useCountry } from '#hooks/useCountry.ts';
import { useEmitPatch } from '#hooks/useEmitPatch.ts';
import AddressInput from '#inputs/AddressInput.vue';
import CompanyNumberInput from '#inputs/CompanyNumberInput.vue';
import CountryInput from '#inputs/CountryInput.vue';
import EmailInput from '#inputs/EmailInput.vue';
import LegalFormInput from '#inputs/LegalFormInput.vue';
import STInputBox from '#inputs/STInputBox.vue';
import VATNumberInput from '#inputs/VATNumberInput.vue';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { SimpleError } from '@stamhoofd/common-errors';
import type { Company } from '@stamhoofd/structures';
import { Address } from '@stamhoofd/structures';
import { CompanyLegalForm, CompanyLegalFormHelper } from '@stamhoofd/structures/CompanyLegalForm.js';
import { RegisteredCompany } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import { Country } from '@stamhoofd/types/Country';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STSplitInputs from '@stamhoofd/ui/layout/STSplitInputs.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref, watch } from 'vue';

import { getRegisteredCompanyDifferences } from '../getRegisteredCompanyDifferences';
import { useRegisteredCompany } from '../useRegisteredCompany';
import CustomPeppolEndpointInput from './CustomPeppolEndpointInput.vue';
import RegisteredCompanyBox from './RegisteredCompanyBox.vue';

/**
 * The billing details of an organization or its customer, filled in by an administrator with the company register.
 * During a checkout we use CompanyInputBox.
 */
const props = defineProps<{
    company: Company;
    validator: Validator;
    isNew: boolean;
}>();

const emit = defineEmits(['patch:company']);
const { addPatch } = useEmitPatch<Company>(props, emit, 'company');
const currentCountry = useCountry();
const errors = useErrors();

const country = computed(() => props.company.address?.country ?? currentCountry.value);
const isBelgium = computed(() => country.value === Country.Belgium);
const isNetherlands = computed(() => country.value === Country.Netherlands);

// Keep the legal form when the user removes it from the name, until the register fills in another name
const originalNameLegalForm = ref(CompanyLegalFormHelper.guessFromName(props.company.name));
const legalForm = computed({
    get: () => {
        if (!props.isNew && props.company.resolvedLegalForm === CompanyLegalForm.UnincorporatedAssociation) {
            return CompanyLegalForm.UnincorporatedAssociation;
        }
        const form = props.company.legalForm ?? CompanyLegalFormHelper.guessFromName(props.company.name) ?? originalNameLegalForm.value;
        // Ask it again when the user changes the country and it doesn't exist there
        return form && CompanyLegalFormHelper.getAll(country.value).includes(form) ? form : null;
    },
    set: (legalForm) => {
        if (legalForm === CompanyLegalForm.UnincorporatedAssociation) {
            addPatch({ legalForm, companyNumber: null, VATNumber: null });
        } else {
            addPatch({ legalForm, companyNumber: props.company.companyNumber ?? '' });
        }
    },
});
const isRegistered = computed(() => legalForm.value !== CompanyLegalForm.UnincorporatedAssociation);

const legalFormError = ref<string | undefined>();
watch(legalForm, () => legalFormError.value = undefined);

const companyNumber = computed({
    get: () => props.company.companyNumber,
    set: companyNumber => addPatch({
        // Also accept a VAT number, which starts with BE
        companyNumber: isBelgium.value && companyNumber ? RegisteredCompany.parseNumber(companyNumber) ?? companyNumber : companyNumber,
        // The server fills it in again for a Belgian company that is subject to VAT
        VATNumber: isBelgium.value ? null : undefined,
    }),
});
/** Only for the Netherlands: the register knows the Belgian numbers, and we can't check those of other countries. */
const VATNumber = computed({
    get: () => props.company.VATNumber,
    set: VATNumber => addPatch({ VATNumber }),
});
const name = computed({
    get: () => props.company.name,
    set: name => addPatch({ name }),
});
const address = computed({
    get: () => props.company.address,
    set: address => addPatch({ address }),
});
const administrationEmail = computed({
    get: () => props.company.administrationEmail,
    set: administrationEmail => addPatch({ administrationEmail }),
});

// The field only saves the number when the user leaves it
const typedNumber = ref<string | null>(null);
watch(companyNumber, () => typedNumber.value = null);

function onTypeNumber(event: Event) {
    typedNumber.value = (event.target as HTMLInputElement).value;
}

// The details before we filled in anything. For new data, first look up the number: the register already knows the rest.
// Null when we should not overwrite what the user or somebody else filled in before.
const original = props.isNew || (!props.company.name && !props.company.address) ? getDetails() : null;
/** The last details we filled in ourselves, to know what the user changed since. */
let prefilled = original;
let prefillCount = 0;
const canFillInDetails = ref(!original);
const areDetailsVisible = computed(() => canFillInDetails.value || !isRegistered.value || !isBelgium.value);

function getDetails(): Pick<Company, 'name' | 'address' | 'legalForm'> {
    const { name, address, legalForm } = props.company;
    return { name, address, legalForm };
}

/** Validating an address also changes its capitals, and the country is a separate choice. */
function isSameAddress(a: Address | null, b: Address | null) {
    const getText = (address: Address | null) => address ? Formatter.slug([address.street, address.number, address.postalCode, address.city].join(' ')) : '';
    return getText(a) === getText(b);
}

/** The address from before we filled in anything, in the country that is chosen now. */
function getOriginalAddress(original: Address | null) {
    if (!props.company.address) {
        return original;
    }
    const address = original?.clone() ?? Address.createDefault(country.value);
    address.country = country.value;
    return address;
}

/** Without data, everything we filled in for another number is removed again. */
function prefill(registeredCompany: RegisteredCompany | null) {
    if (!original || !prefilled || prefilled.name !== props.company.name || !isSameAddress(prefilled.address, props.company.address)) {
        // Don't overwrite what the user changed
        return;
    }
    const isLegalFormChosen = props.company.legalForm !== prefilled.legalForm;
    const details = {
        name: registeredCompany?.name ?? original.name,
        address: registeredCompany?.address ?? getOriginalAddress(original.address),
        // Don't change the choice of the user: we show the difference instead
        legalForm: isLegalFormChosen ? props.company.legalForm : registeredCompany?.legalForm ?? original.legalForm,
    };
    if (details.name === props.company.name && details.address?.toString() === props.company.address?.toString() && details.legalForm === props.company.legalForm) {
        return;
    }
    originalNameLegalForm.value = CompanyLegalFormHelper.guessFromName(details.name);
    prefillCount++;
    prefilled = { ...details, legalForm: isLegalFormChosen ? prefilled.legalForm : details.legalForm };
    addPatch(details);
}

// The address contains the country, but is still hidden before the lookup
const selectedCountry = computed({
    get: () => country.value,
    set: (country) => {
        const address = props.company.address?.clone() ?? Address.createDefault(country);
        address.country = country;
        addPatch({ address });
    },
});

const { registeredCompany, isLoading, waitUntilLoaded } = useRegisteredCompany(computed(() => {
    return isRegistered.value && isBelgium.value ? typedNumber.value ?? companyNumber.value ?? '' : '';
}), {
    onLoaded: (registeredCompany) => {
        if (registeredCompany === null) {
            return;
        }
        canFillInDetails.value = true;
        if (typedNumber.value !== null) {
            // The other fields can already need the number while the user is still in the field
            companyNumber.value = typedNumber.value;
        }
        prefill(registeredCompany?.isActive ? registeredCompany : null);
    },
});

function getParsedNumber() {
    return RegisteredCompany.parseNumber(typedNumber.value ?? companyNumber.value ?? '');
}

/** The user first has to look up the number, or correct it when it doesn't exist. We don't block when the register is unavailable. */
const isBlocked = computed(() => !areDetailsVisible.value || registeredCompany.value === null);

const differences = computed(() => {
    return registeredCompany.value ? getRegisteredCompanyDifferences(props.company.patch({ legalForm: legalForm.value }), registeredCompany.value) : [];
});

/** The company is no longer liable for VAT. The user can't see or change the VAT number of a Belgian company. */
const hasOutdatedVATNumber = computed(() => !!registeredCompany.value?.isActive && !registeredCompany.value.hasVATNumber && !!props.company.VATNumber);

function fillIn({ name, legalForm, address }: Pick<RegisteredCompany, 'name' | 'legalForm' | 'address'>) {
    if (name) {
        originalNameLegalForm.value = CompanyLegalFormHelper.guessFromName(name);
    }
    if (prefilled) {
        // From now on this is our data again, so it doesn't stay for another number
        prefilled = {
            name: name ?? props.company.name,
            address: address ?? props.company.address,
            legalForm: legalForm ?? prefilled.legalForm,
        };
    }
    addPatch({
        name: name ?? undefined,
        legalForm: legalForm ?? undefined,
        address: address ?? undefined,
    });
}

useValidation(props.validator, () => {
    let isValid = true;
    errors.errorBox = null;
    if (!legalForm.value) {
        legalFormError.value = $t('%aQ9');
        isValid = false;
    }

    if (!areDetailsVisible.value) {
        // The user has to see the details before saving them
        return false;
    }

    if (legalForm.value && legalForm.value !== props.company.legalForm) {
        // Save the legal form we recognised in the name. That is not a choice of the user.
        if (prefilled) {
            prefilled = { ...prefilled, legalForm: legalForm.value };
        }
        addPatch({ legalForm: legalForm.value });
    }
    if (props.company.VATNumber && !isBelgium.value && !isNetherlands.value) {
        // Filled in before the user chose another country
        addPatch({ VATNumber: null });
    }

    if (name.value.length < 2) {
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'missing_field',
            field: 'companyName',
            message: 'Company name is too short',
            human: $t('%gL'),
        }));
        isValid = false;
    }
    return isValid;
});

/**
 * Ask which data is right when the company register (KBO) says something else. Call it when everything is valid.
 * The user can choose the data of the register, so read the company again afterwards.
 */
async function confirmDifferences(): Promise<boolean> {
    const previousCount = prefillCount;
    const previousNumber = getParsedNumber();
    await waitUntilLoaded();

    if (isBlocked.value || previousCount !== prefillCount || previousNumber !== getParsedNumber()) {
        // The user first has to see what we just filled in, or is still changing the number
        return false;
    }
    if (!await chooseDetails()) {
        return false;
    }
    if (hasOutdatedVATNumber.value) {
        // The server asks VIES again, and fills it in again when VIES says the company is still liable for VAT
        addPatch({ VATNumber: null });
    }
    return true;
}

/** Returns false when the user cancels. */
async function chooseDetails(): Promise<boolean> {
    const registered = registeredCompany.value;
    if (!registered || differences.value.length === 0) {
        return true;
    }
    const choice = await CenteredMessage.show({
        title: $t('De gegevens verschillen van de KBO'),
        description: $t('%aKP'),
        diff: { beforeLabel: $t('%aLg'), afterLabel: $t('%aKR'), items: differences.value },
        buttons: [
            // A stopped company is most often the wrong number
            ...(registered.isActive ? [{ text: $t('%aHp'), value: 'use-register' as const }] : []),
            { text: $t('%Zdp'), value: 'keep', type: 'destructive' },
            { text: $t('%1Lh'), value: 'cancel', type: 'secundary' },
        ],
    });
    if (choice === 'use-register') {
        fillIn(registered);
    }
    return choice !== 'cancel';
}

defineExpose({ confirmDifferences, isBlocked, registeredCompany, hasOutdatedVATNumber });
</script>

<style scoped lang="scss">
.field-description {
    margin-top: -4px;
    padding-bottom: 12px;
}
</style>
