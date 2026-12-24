<template>
    <SaveView :title="title" :loading="saving" :disabled="!selected || registeredCompany === null" :save-text="$t('%16p')" save-icon-right="arrow-right" prefer-large-button @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('We vullen deze gegevens al voor je in bij Stripe. Kies de vereniging of het bedrijf van de bankrekening waarop je het geld wilt ontvangen.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STMessageBox v-if="companies.length === 0">
            {{ $t('Je hebt nog geen facturatiegegevens. Voeg ze eerst toe.') }}
        </STMessageBox>

        <STList v-else>
            <STRadioListItem
                v-for="company of companies"
                :key="company.id"
                v-model="selectedId"
                :value="company.id"
                name="stripe-company"
                :title="company.name"
                :description="getDescription(company)"
                :disabled="saving"
                data-testid="stripe-company"
            >
                <template #right>
                    <STButton variant="icon" icon="edit" :label="$t('%4H')" :disabled="saving" @click="editCompany(company)" />
                </template>
                <template v-if="needsLegalForm(company) || !company.address || registeredCompany === null" #default>
                    <STMessageBox v-if="!company.address" variant="warning" size="small">
                        {{ $t('Het adres ontbreekt nog.') }}
                        <template #button>
                            <STButton variant="outline" size="small" icon="edit" @click="editCompany(company)">
                                {{ $t('Aanvullen') }}
                            </STButton>
                        </template>
                    </STMessageBox>
                    <STMessageBox v-else-if="registeredCompany === null" variant="warning" size="small">
                        {{ $t('We vinden dit ondernemingsnummer niet in de KBO. Kijk het na. Pas opgericht? Probeer het dan over enkele dagen opnieuw.') }}
                        <template #button>
                            <STButton variant="outline" size="small" icon="edit" @click="editCompany(company)">
                                {{ $t('Aanpassen') }}
                            </STButton>
                        </template>
                    </STMessageBox>
                    <LegalFormInput v-else v-model="legalForm" :country="company.address.country" :error="legalFormError" />
                </template>
            </STRadioListItem>
        </STList>

        <STButtonBar>
            <STButton :variant="companies.length ? 'text' : 'primary'" icon="add" data-testid="add-company" :disabled="saving" @click="addCompany">
                {{ $t('Facturatiegegevens toevoegen') }}
            </STButton>
        </STButtonBar>
    </SaveView>
</template>

<script lang="ts" setup>
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { usePresent, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization';
import LegalFormInput from '@stamhoofd/components/inputs/LegalFormInput.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { useRegisteredCompany } from '@stamhoofd/components/organizations/useRegisteredCompany.ts';
import { Company, Organization, OrganizationMetaData } from '@stamhoofd/structures';
import type { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { CompanyLegalFormHelper } from '@stamhoofd/structures/CompanyLegalForm.js';
import { Country } from '@stamhoofd/types/Country';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref, watch } from 'vue';

const props = defineProps<{
    /** Creates the account and opens Stripe. */
    createHandler: (data: { companyId: string; website: string }) => Promise<void>;
    patchOrganizationHandler: (patch: AutoEncoderPatchType<Organization>) => Promise<void>;
}>();

const title = $t('Voor wie is dit account?');
const organization = useRequiredOrganization();
const present = usePresent();
const show = useShow();
const errors = useErrors();
const saving = ref(false);

const companies = computed(() => organization.value.meta.companies);
const selectedId = ref<string | undefined>(companies.value[0]?.id);
const selected = computed(() => companies.value.find(c => c.id === selectedId.value) ?? null);

// A number that doesn't exist has to be corrected before we send it to Stripe
const { registeredCompany, waitUntilLoaded } = useRegisteredCompany(computed(() => {
    const company = selected.value;
    return company?.address?.country === Country.Belgium ? company.VATNumber ?? company.companyNumber ?? '' : '';
}));

/** Only what the user chose, because the suggestion follows the details of the company. */
const chosenLegalForm = ref<CompanyLegalForm | null>(null);
const legalForm = computed({
    get: () => chosenLegalForm.value ?? (selected.value ? CompanyLegalFormHelper.guessFromName(selected.value.name) : null) ?? registeredCompany.value?.legalForm ?? null,
    set: legalForm => chosenLegalForm.value = legalForm,
});
const legalFormError = ref<string | undefined>();

// Not every legal form exists in another country
watch([selectedId, () => selected.value?.address?.country], () => {
    chosenLegalForm.value = null;
});

watch([selectedId, legalForm], () => {
    legalFormError.value = undefined;
});

function needsLegalForm(company: Company) {
    return company.resolvedLegalForm === null;
}

function getDescription(company: Company) {
    const form = company.resolvedLegalForm;
    const country = company.address?.country ?? organization.value.address.country;
    return [
        [form ? CompanyLegalFormHelper.getName(form, country) : null, company.VATNumber ?? company.companyNumber].filter(Boolean).join(' · '),
        company.address?.shortString(),
    ].filter(Boolean).join('\n');
}

async function patchCompanies(change: (meta: AutoEncoderPatchType<OrganizationMetaData>) => void) {
    const meta = OrganizationMetaData.patch({});
    change(meta);
    await props.patchOrganizationHandler(Organization.patch({ meta }));
}

async function addCompany() {
    const company = Company.create({
        name: organization.value.name,
        address: organization.value.address,
    });

    await present({
        components: [
            AsyncComponent(() => import('@stamhoofd/components/organizations/components/EditCompanyView.vue'), {
                company,
                isNew: true,
                saveHandler: async (patch: AutoEncoderPatchType<Company>) => {
                    await patchCompanies(meta => meta.companies.addPut(company.patch(patch)));
                    selectedId.value = company.id;
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function editCompany(company: Company) {
    await present({
        components: [
            AsyncComponent(() => import('@stamhoofd/components/organizations/components/EditCompanyView.vue'), {
                // With the chosen legal form, otherwise the form saves the one in the name
                company: company.id === selectedId.value && needsLegalForm(company) && chosenLegalForm.value ? company.patch({ legalForm: chosenLegalForm.value }) : company,
                isNew: false,
                saveHandler: async (patch: AutoEncoderPatchType<Company>) => {
                    patch.id = company.id;
                    await patchCompanies(meta => meta.companies.addPatch(patch));
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function goNext() {
    const company = selected.value;
    if (saving.value || !company) {
        return;
    }
    errors.errorBox = null;

    if (!company.address) {
        await editCompany(company);
        return;
    }

    saving.value = true;
    try {
        await waitUntilLoaded();
        if (registeredCompany.value === null) {
            return;
        }

        if (needsLegalForm(company) && !legalForm.value) {
            legalFormError.value = $t('Kies een rechtsvorm');
            return;
        }

        if (needsLegalForm(company)) {
            await patchCompanies(meta => meta.companies.addPatch(Company.patch({ id: company.id, legalForm: legalForm.value })));
        }
        await show({
            components: [
                AsyncComponent(() => import('./StripeWebsiteView.vue'), {
                    createHandler: (website: string) => props.createHandler({ companyId: company.id, website }),
                }),
            ],
        });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}

defineExpose({
    // Otherwise the next step still opens after closing the steps
    shouldNavigateAway: () => !saving.value,
});
</script>
