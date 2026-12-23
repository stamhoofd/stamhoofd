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
import { useLoadOrganizationAdmins } from '@stamhoofd/components/admins/hooks/useLoadAdmins';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization';
import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform';
import { useUser } from '@stamhoofd/components/hooks/useUser';
import LegalFormInput from '@stamhoofd/components/inputs/LegalFormInput.vue';
import { useOrganizationPaymentMandates } from '@stamhoofd/components/mandates/useOrganizationPaymentMandates';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { useRegisteredCompany } from '@stamhoofd/components/organizations/useRegisteredCompany.ts';
import type { User } from '@stamhoofd/structures';
import { Company, Organization, OrganizationMetaData } from '@stamhoofd/structures';
import type { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { CompanyLegalFormHelper } from '@stamhoofd/structures/CompanyLegalForm.js';
import type { MollieAccount } from '@stamhoofd/structures/MollieAccount.js';
import type { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { Country } from '@stamhoofd/types/Country';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, reactive, ref, watch } from 'vue';
import { createStripeDraft } from './createStripeDraft';
import { getStripeBankAccountSuggestions } from './getStripeBankAccountSuggestions';
import { getStripePersonSuggestions } from './getStripePersonSuggestions';

const props = defineProps<{
    /** Creates the account and opens Stripe. */
    createHandler: (body: ConnectStripeBody) => Promise<void>;
    patchOrganizationHandler: (patch: AutoEncoderPatchType<Organization>) => Promise<void>;
    /** Null when Mollie is not connected. */
    mollieAccount: MollieAccount | null;
}>();

const title = $t('Voor wie is dit account?');
const organization = useRequiredOrganization();
const user = useUser();
const present = usePresent();
const show = useShow();
const errors = useErrors();
const saving = ref(false);

// Loaded in the first step, so the suggestions are ready in the next ones. We can do without when this fails.
const platform = usePlatform();
const hasPersonsAndBankAccount = useFeatureFlag()('stripe-kyc');
const admins = ref<User[]>([]);
const loadAdmins = useLoadOrganizationAdmins();
if (hasPersonsAndBankAccount) {
    loadAdmins().then((r) => {
        admins.value = r.users;
    }).catch(reportCaughtException('browser.dashboard.stripe_company_view'));
}
const sellingOrganizationId = platform.value.membershipOrganizationId;
const mandates = hasPersonsAndBankAccount && sellingOrganizationId
    ? useOrganizationPaymentMandates({ sellingOrganizationId, errors: { errorBox: null } }).mandates
    : ref(null);

/** Kept while going back and forth between the steps. Another company or legal form has other directors. */
let draft: ConnectStripeBody | null = null;
let draftLegalForm: CompanyLegalForm | null = null;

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
        await showWebsite();
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}

async function showWebsite() {
    // Read again: the legal form can just have been saved
    const company = selected.value;
    if (!company) {
        return;
    }
    const legalForm = company.resolvedLegalForm;

    if (!draft || draft.companyId !== company.id || draftLegalForm !== legalForm) {
        draft = reactive(createStripeDraft({
            organization: organization.value,
            company,
            user: user.value,
            website: draft?.website ?? '',
            includePersons: hasPersonsAndBankAccount,
        })) as ConnectStripeBody;
        draftLegalForm = legalForm;
    }
    const currentDraft = draft;
    const stakeholders = legalForm && CompanyLegalFormHelper.getStakeholders(legalForm);

    const showBankAccount = () => show({
        components: [
            AsyncComponent(() => import('./StripeBankAccountView.vue'), {
                draft: currentDraft,
                company,
                suggestions: getStripeBankAccountSuggestions({
                    organization: organization.value,
                    company,
                    mollieAccount: props.mollieAccount,
                    mandates: mandates.value ?? [],
                }),
                createHandler: props.createHandler,
            }),
        ],
    });
    const showRepresentative = () => show({
        components: [
            AsyncComponent(() => import('./StripeRepresentativeView.vue'), { draft: currentDraft, nextHandler: showBankAccount }),
        ],
    });
    const showPersons = () => show({
        components: [
            AsyncComponent(() => import('./StripePersonsView.vue'), {
                draft: currentDraft,
                company,
                stakeholders,
                suggestions: stakeholders === 'one-person'
                    ? []
                    : getStripePersonSuggestions({ organization: organization.value, user: user.value, admins: admins.value }),
                nextHandler: stakeholders === 'one-person' ? showBankAccount : showRepresentative,
            }),
        ],
    });
    const showActivity = () => show({
        components: [
            AsyncComponent(() => import('./StripeActivityView.vue'), {
                draft: currentDraft,
                isLastStep: !hasPersonsAndBankAccount,
                nextHandler: hasPersonsAndBankAccount ? (stakeholders ? showPersons : showBankAccount) : () => props.createHandler(currentDraft),
            }),
        ],
    });
    await show({
        components: [
            AsyncComponent(() => import('./StripeWebsiteView.vue'), { draft: currentDraft, nextHandler: showActivity }),
        ],
    });
}

defineExpose({
    // Otherwise the next step still opens after closing the steps
    shouldNavigateAway: () => !saving.value,
});
</script>
