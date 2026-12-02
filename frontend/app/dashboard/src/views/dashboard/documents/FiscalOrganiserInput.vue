<template>
    <div class="container">
        <STList>
            <RadioListItem v-for="company of companies" :key="company.id" v-model="selected" :label="company.name" :value="company.id" :disabled="!canChoose(company)">
                <p v-if="company.VATNumber" class="style-description-small">
                    {{ company.VATNumber }} {{ $t('%Gn') }}
                </p>
                <p v-else-if="company.companyNumber" class="style-description-small">
                    {{ company.companyNumber }} {{ $t('%eS') }}
                </p>
                <p v-else class="style-description-small">
                    {{ $t('%1CH') }}
                </p>
                <p v-if="company.address" class="style-description-small">
                    {{ company.address.shortString() }}
                </p>
                <p v-if="!canChoose(company)" class="style-description-small">
                    {{ $t('Ander ondernemingsnummer dan op de gepubliceerde attesten') }}
                </p>
            </RadioListItem>

            <RadioListItem v-model="selected" :label="$t('%1JG')" :value="CUSTOM" />
        </STList>

        <p v-if="companies.length === 0" class="info-box">
            {{ $t('Je hebt nog geen facturatiegegevens toegevoegd aan jouw vereniging. Stel ze in om ze hier te kiezen, of vul andere gegevens in.') }}
        </p>

        <p v-if="auth.hasFullAccess()" class="style-button-bar">
            <button v-if="companies.length === 0" type="button" class="button primary" @click="editBillingSettings">
                <span>{{ $t('%9H') }}</span>
            </button>
            <button v-else type="button" class="button text" @click="editBillingSettings">
                <span class="icon edit" />
                <span>{{ $t('%eT') }}</span>
            </button>
        </p>

        <template v-if="selected === CUSTOM">
            <template v-for="record of records" :key="record.id">
                <RecordAnswerInput :record="record" :answers="answers" :validator="validator" :mark-reviewed="true" :disabled="isLocked(record)" @patch="patchCustom" />
                <p v-if="isLocked(record)" class="style-description-small">
                    {{ $t('Het ondernemingsnummer kan je enkel wijzigen zolang de fiscale attesten een klad zijn.') }}
                </p>
            </template>
        </template>
    </div>
</template>

<script lang="ts" setup>
import { PatchMap } from '@stamhoofd/common-encoding';
import { usePresent } from '@stamhoofd/browser-navigation';
import { canChooseFiscalOrganiserCompany, findFiscalOrganiserCompany, getDistinctFiscalOrganiserCompanies, getFiscalOrganiserFromCompany } from '@stamhoofd/components/companies/fiscalOrganiser.ts';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import type { Validator } from '@stamhoofd/components/errors/Validator.ts';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import RadioListItem from '@stamhoofd/components/inputs/RadioListItem.vue';
import RecordAnswerInput from '@stamhoofd/components/inputs/RecordAnswerInput.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import type { Company, FiscalOrganiserData, PatchAnswers, RecordAnswer, RecordSettings } from '@stamhoofd/structures';
import { FiscalOrganiser, FiscalOrganiserField, RecordAddressAnswer, RecordTextAnswer } from '@stamhoofd/structures';
import { computed, ref, watch } from 'vue';

const props = defineProps<{
    /**
     * The name, company number and address fields of the template definition
     */
    records: RecordSettings[];
    answers: Map<string, RecordAnswer>;
    validator: Validator;
    /**
     * The certificates that were published carry the company number, so it cannot change any longer
     */
    companyNumberLocked: boolean;
}>();

const emit = defineEmits<{
    patch: [patch: PatchAnswers];
}>();

const CUSTOM = 'custom';

const auth = useAuth();
const present = usePresent();
const organization = useRequiredOrganization();

const companies = computed(() => getDistinctFiscalOrganiserCompanies(organization.value.meta.companies));
const organiser = computed(() => FiscalOrganiser.getOrganiser(props.answers));
const matchingCompany = computed(() => findFiscalOrganiserCompany(companies.value, organiser.value));

/**
 * Set when "Andere" is chosen or typed in, so it stays selected while the typed data happens to equal a company
 */
const isEditingCustom = ref(false);

/**
 * Restored when switching back to "Andere" after choosing a company
 */
let customOrganiser: FiscalOrganiserData | null = matchingCompany.value ? null : organiser.value;

// After editing the billing settings a company can hold the stored organiser
watch(companies, () => {
    if (matchingCompany.value) {
        isEditingCustom.value = false;
    }
}, { deep: true });

function canChoose(company: Company) {
    return canChooseFiscalOrganiserCompany(company, props.companyNumberLocked ? { companyNumber: organiser.value.companyNumber } : null);
}

function isLocked(record: RecordSettings) {
    return props.companyNumberLocked && record.id === FiscalOrganiserField.CompanyNumber;
}

const selected = computed({
    get: () => (isEditingCustom.value || !matchingCompany.value) ? CUSTOM : matchingCompany.value.id,
    set: (id: string) => {
        if (id === CUSTOM) {
            if (selected.value !== CUSTOM) {
                setOrganiser(customOrganiser ?? { name: null, companyNumber: null, address: null });
            }
            isEditingCustom.value = true;
            return;
        }
        const company = companies.value.find(c => c.id === id);
        if (!company || !canChoose(company)) {
            return;
        }
        if (selected.value === CUSTOM) {
            customOrganiser = organiser.value;
        }
        isEditingCustom.value = false;
        setOrganiser(getFiscalOrganiserFromCompany(company));
    },
});

function patchCustom(patch: PatchAnswers) {
    isEditingCustom.value = true;
    emit('patch', patch);
}

function getRecord(id: string) {
    return props.records.find(r => r.id === id) ?? null;
}

/**
 * Keeps the stored company number once it is locked: a company that is allowed has the same number, maybe written
 * differently (BE0123456749 or 0123.456.749).
 */
function setOrganiser(data: FiscalOrganiserData) {
    const patch = new PatchMap() as PatchAnswers;

    const name = getRecord(FiscalOrganiserField.CompanyName);
    if (name) {
        patch.set(name.id, data.name ? RecordTextAnswer.create({ settings: name, value: data.name }) : null);
    }

    const companyNumber = getRecord(FiscalOrganiserField.CompanyNumber);
    if (companyNumber && !props.companyNumberLocked) {
        patch.set(companyNumber.id, data.companyNumber ? RecordTextAnswer.create({ settings: companyNumber, value: data.companyNumber }) : null);
    }

    const address = getRecord(FiscalOrganiserField.CompanyAddress);
    if (address) {
        patch.set(address.id, data.address ? RecordAddressAnswer.create({ settings: address, address: data.address.clone() }) : null);
    }

    emit('patch', patch);
}

async function editBillingSettings() {
    await present({
        components: [
            AsyncComponent(() => import('@stamhoofd/components/organizations/GeneralSettingsView.vue'), {}),
        ],
        modalDisplayStyle: 'popup',
    });
}
</script>
