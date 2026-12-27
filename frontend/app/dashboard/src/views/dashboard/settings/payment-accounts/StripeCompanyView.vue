<template>
    <SaveView :title="title" :loading="saving" :disabled="companies.length ? !selected || registeredCompany === null : companyInput?.isBlocked" :action="{ type: 'next' }" @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>
            {{ companies.length ? $t('%aRr') : $t('%aSF') }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <OrganizationCompanyInputBox v-if="companies.length === 0" ref="companyInput" :company="newCompany" :validator="errors.validator" is-new @patch:company="patchNewCompany" />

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
                        {{ $t('%aSB') }}
                        <template #button>
                            <STButton variant="outline" size="small" icon="edit" @click="editCompany(company)">
                                {{ $t('%aNO') }}
                            </STButton>
                        </template>
                    </STMessageBox>
                    <STMessageBox v-else-if="registeredCompany === null" variant="warning" size="small">
                        {{ $t('%aHE') }}
                        <template #button>
                            <STButton variant="outline" size="small" icon="edit" @click="editCompany(company)">
                                {{ $t('%e5') }}
                            </STButton>
                        </template>
                    </STMessageBox>
                    <LegalFormInput v-else v-model="legalForm" :country="company.address.country" :error="legalFormError" />
                </template>
            </STRadioListItem>
        </STList>

        <STButtonBar v-if="companies.length">
            <STButton variant="text" icon="add" data-testid="add-company" :disabled="saving" @click="addCompany">
                {{ $t('%aK3') }}
            </STButton>
        </STButtonBar>

        <template v-if="createStandardHandler">
            <STSeparator />
            <STButtonBar size="small">
                <STButton variant="text" size="small" data-testid="standard-stripe-account" :disabled="saving" @click="showStandardAccount(createStandardHandler)">
                    {{ $t('%aMw') }}
                </STButton>
            </STButtonBar>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { usePresent, useShow } from '@stamhoofd/browser-navigation';
import { useLoadOrganizationAdmins } from '@stamhoofd/components/admins/hooks/useLoadAdmins';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useMembersObjectFetcher } from '@stamhoofd/components/fetchers/useMembersObjectFetcher';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization';
import { useAuth } from '@stamhoofd/components/hooks/useAuth';
import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag';
import { usePatch } from '@stamhoofd/components/hooks/usePatch';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform';
import { useUser } from '@stamhoofd/components/hooks/useUser';
import LegalFormInput from '@stamhoofd/components/inputs/LegalFormInput.vue';
import { useOrganizationPaymentMandates } from '@stamhoofd/components/mandates/useOrganizationPaymentMandates';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import OrganizationCompanyInputBox from '@stamhoofd/components/organizations/components/OrganizationCompanyInputBox.vue';
import { useRegisteredCompany } from '@stamhoofd/components/organizations/useRegisteredCompany.ts';
import type { PaymentMethod, PlatformMember, User } from '@stamhoofd/structures';
import { Company, LimitedFilteredRequest, Organization, OrganizationMetaData } from '@stamhoofd/structures';
import { CompanyLegalForm, CompanyLegalFormHelper } from '@stamhoofd/structures/CompanyLegalForm.js';
import type { MollieAccount } from '@stamhoofd/structures/MollieAccount.js';
import { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import type { RegisteredCompany } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import { StripePaymentMethodHelper } from '@stamhoofd/structures/StripePaymentMethod.js';
import { Country } from '@stamhoofd/types/Country';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { createStripeBody, getInitialPersons, getPersonsForStripe } from './createStripeBody';
import { getStripeBankAccountSuggestions } from './getStripeBankAccountSuggestions';
import { createStripeDirectors, getRegisteredDirectors, getRegisteredNumber, getStripePersonSuggestions, hasStripePersonDetails } from './getStripePersonSuggestions';
import { loadStripeDraft, removeStripeDraft, saveStripeDraft, StripeDraft } from './stripeDraftStorage';
import type { StripeOnboardingStep } from './useStripeOnboarding';
import { useStripeOnboarding, useStripeOnboardingStep } from './useStripeOnboarding';

const props = defineProps<{
    /** Creates the account and opens Stripe. */
    createHandler: (body: ConnectStripeBody) => Promise<void>;
    patchOrganizationHandler: (patch: AutoEncoderPatchType<Organization>) => Promise<void>;
    /** Creates an account that the organization manages itself. Null when that isn't a separate choice. */
    createStandardHandler: ((paymentMethods: PaymentMethod[]) => Promise<void>) | null;
    /** Null when Mollie is not connected. */
    mollieAccount: MollieAccount | null;
}>();

const title = $t('%aPV');
const organization = useRequiredOrganization();
const user = useUser();
const auth = useAuth();
const present = usePresent();
const show = useShow();
const errors = useErrors();
const saving = ref(false);

// Loaded in the first step, so the suggestions are ready in the next ones. We can do without when this fails.
const platform = usePlatform();
const hasPersonsAndBankAccount = useFeatureFlag()('stripe-kyc');
const admins = ref<User[]>([]);
const adminMembers = shallowRef<PlatformMember[]>([]);
const loadAdmins = useLoadOrganizationAdmins();
const memberFetcher = useMembersObjectFetcher();

async function loadPersons() {
    if (!auth.hasFullAccess()) {
        // Not allowed to see the other administrators
        return;
    }
    admins.value = (await loadAdmins()).users;

    // Administrators who have a function are linked to a member, of which we know the birthday, address and phone number
    const memberIds = admins.value.flatMap(a => a.memberId ?? []).slice(0, 100);
    if (memberIds.length) {
        const { results } = await memberFetcher.fetch(new LimitedFilteredRequest({ filter: { id: { $in: memberIds } }, limit: 100 }));
        adminMembers.value = results;
    }
}
const loadingPersons = hasPersonsAndBankAccount
    ? loadPersons().catch(reportCaughtException('browser.dashboard.stripe_company_view'))
    : null;
const sellingOrganizationId = platform.value.membershipOrganizationId;
const mandates = hasPersonsAndBankAccount && sellingOrganizationId
    ? useOrganizationPaymentMandates({ sellingOrganizationId, errors: { errorBox: null } }).mandates
    : ref(null);

const companies = computed(() => organization.value.meta.companies);
const selectedId = ref<string | undefined>(companies.value[0]?.id);

/** Kept while going back and forth between the steps. */
const draft = shallowRef<StripeDraft | null>(null);

// Continue with what was filled in before the steps were interrupted
const loadingDraft = restoreDraft().catch(reportCaughtException('browser.dashboard.stripe_company_view'));

async function restoreDraft() {
    const saved = user.value && await loadStripeDraft(organization.value.id, user.value.id);
    const company = saved && companies.value.find(c => c.id === saved.body.companyId);
    if (!saved || !company) {
        return;
    }
    if (!hasPersonsAndBankAccount) {
        saved.body.persons = [];
        saved.body.bankAccount = null;
    } else if (!saved.body.persons.length) {
        // The feature flag can be off while the draft was made
        saved.body.persons = getInitialPersons(organization.value, company, user.value);
    }
    draft.value = reactive(saved) as StripeDraft;
    selectedId.value = saved.body.companyId;
}

watch(() => draft.value, (draft) => {
    if (draft) {
        saveStripeDraft(draft).catch(reportCaughtException('browser.dashboard.stripe_company_view'));
    }
}, { deep: true });

async function removeDraft() {
    draft.value = null;
    await removeStripeDraft().catch(reportCaughtException('browser.dashboard.stripe_company_view'));
}

async function createAccount(body: ConnectStripeBody) {
    try {
        await props.createHandler(body);
    } catch (e) {
        if ((isSimpleError(e) || isSimpleErrors(e)) && e.hasFieldThatStartsWith('website')) {
            await onboarding?.returnToStep('website', e);
        }
        throw e;
    }
    await removeDraft();
}

/** Other persons, bank accounts and activities belong to another company. */
async function confirmOtherCompany(company: Company): Promise<boolean> {
    // Without payment methods, only the website is filled in. We keep that.
    if (!draft.value || draft.value.body.companyId === company.id || draft.value.body.paymentMethods === null) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%aPh', { name: company.name }),
        description: $t('%aKT'),
        confirmText: $t('%aME'),
    });
}
const selected = computed(() => companies.value.find(c => c.id === selectedId.value) ?? null);

// Without billing details, the form is part of this step
const companyInput = useTemplateRef('companyInput');
const { patched: newCompany, addPatch: patchNewCompany, hasChanges: hasNewCompanyChanges } = usePatch(Company.create({
    name: organization.value.name,
    address: organization.value.address,
}));

/** The form already looked up the number of this company. */
const checkedCompanyId = ref<string | null>(null);
let checkedRegisteredCompany: RegisteredCompany | null = null;

// A number that doesn't exist has to be corrected before we send it to Stripe
const { registeredCompany, waitUntilLoaded } = useRegisteredCompany(computed(() => {
    const company = selected.value;
    return company?.id !== checkedCompanyId.value && company?.address?.country === Country.Belgium ? company.VATNumber ?? company.companyNumber ?? '' : '';
}));

/** To replace them when the number of the company is corrected. */
let filledInDirectors: { companyNumber: string | null; ids: string[] } | null = null;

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

const steps = computed<StripeOnboardingStep[]>(() => {
    const form = (selected.value ?? newCompany.value).resolvedLegalForm ?? legalForm.value;
    // Most legal forms have directors, so expect them as long as we don't know it
    const hasPersons = form === null || CompanyLegalFormHelper.getStakeholders(form) !== null;
    return [
        'company',
        'website',
        'payment-methods',
        'activity',
        ...(hasPersonsAndBankAccount ? [...(hasPersons ? ['persons' as const] : []), 'bank-account' as const] : []),
    ];
});
const onboarding = useStripeOnboarding();
watch(steps, (steps) => {
    if (onboarding) {
        onboarding.steps.value = steps;
    }
}, { immediate: true });
useStripeOnboardingStep('company', goNext);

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

/** Returns false when the user still has to change something. */
async function saveNewCompany(): Promise<boolean> {
    if (!await errors.validator.validate() || !await companyInput.value?.confirmDifferences()) {
        return false;
    }
    const company = newCompany.value;
    checkedCompanyId.value = company.id;
    checkedRegisteredCompany = companyInput.value?.registeredCompany ?? null;
    await patchCompanies(meta => meta.companies.addPut(company));
    selectedId.value = company.id;
    return true;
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

async function showStandardAccount(createHandler: (paymentMethods: PaymentMethod[]) => Promise<void>) {
    await show({
        components: [
            AsyncComponent(() => import('./StripeStandardAccountView.vue'), {
                hasExistingAccount: false,
                createHandler: async (paymentMethods: PaymentMethod[]) => {
                    await createHandler(paymentMethods);
                    await removeDraft();
                },
            }),
        ],
    });
}

async function goNext() {
    if (saving.value) {
        return;
    }
    errors.errorBox = null;

    saving.value = true;
    try {
        // Can select another company
        await loadingDraft;
        if (companies.value.length === 0 && !await saveNewCompany()) {
            return;
        }
        const company = selected.value;
        if (!company) {
            return;
        }
        if (!company.address) {
            await editCompany(company);
            return;
        }

        await waitUntilLoaded();
        if (registeredCompany.value === null) {
            return;
        }

        if (needsLegalForm(company) && !legalForm.value) {
            legalFormError.value = $t('%aQ9');
            return;
        }

        if (needsLegalForm(company)) {
            await patchCompanies(meta => meta.companies.addPatch(Company.patch({ id: company.id, legalForm: legalForm.value })));
        }
        await showWebsite(company.id);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}

function isOnePerson(legalForm: CompanyLegalForm | null) {
    return legalForm === CompanyLegalForm.SoleProprietorship;
}

async function showWebsite(companyId: string) {
    // Read again: the legal form can just have been saved
    const company = companies.value.find(c => c.id === companyId);
    if (!company) {
        return;
    }
    if (!await confirmOtherCompany(company)) {
        return;
    }
    const legalForm = company.resolvedLegalForm;

    if (draft.value?.body.companyId === company.id) {
        // The other legal forms have the same kind of persons
        if (hasPersonsAndBankAccount && isOnePerson(draft.value.legalForm) !== isOnePerson(legalForm)) {
            draft.value.body.persons = getInitialPersons(organization.value, company, user.value);
        }
        draft.value.legalForm = legalForm;
    } else {
        const body = createStripeBody({
            organization: organization.value,
            company,
            user: user.value,
            website: draft.value?.body.website ?? '',
            includePersons: hasPersonsAndBankAccount,
        });
        draft.value = reactive(StripeDraft.create({
            organizationId: organization.value.id,
            userId: user.value?.id ?? '',
            body,
            legalForm,
        })) as StripeDraft;
    }
    const currentDraft = draft.value;
    const currentBody = currentDraft.body;
    const registeredDirectors = getRegisteredDirectors(company, [registeredCompany.value, checkedRegisteredCompany]);
    const stakeholders = legalForm && CompanyLegalFormHelper.getStakeholders(legalForm);
    const create = (body: ConnectStripeBody) => createAccount(ConnectStripeBody.create({ ...body, persons: getPersonsForStripe(body.persons, stakeholders) }));

    const showBankAccount = () => show({
        components: [
            AsyncComponent(() => import('./StripeBankAccountView.vue'), {
                draft: currentBody,
                company,
                suggestions: getStripeBankAccountSuggestions({
                    organization: organization.value,
                    company,
                    mollieAccount: props.mollieAccount,
                    mandates: mandates.value ?? [],
                }),
                createHandler: create,
            }),
        ],
    });
    const showRepresentative = () => show({
        components: [
            AsyncComponent(() => import('./StripeRepresentativeView.vue'), {
                draft: currentBody,
                stakeholders,
                organizationAddresses: [organization.value.address, company.address].filter(a => a !== null),
                nextHandler: showBankAccount,
            }),
        ],
    });
    const showPersons = async () => {
        await loadingPersons;
        const administrators = { organization: organization.value, user: user.value, admins: admins.value, members: adminMembers.value.map(m => m.member) };
        const companyNumber = getRegisteredNumber(company);
        if (filledInDirectors && filledInDirectors.companyNumber !== companyNumber) {
            const { ids } = filledInDirectors;
            currentBody.persons = currentBody.persons.filter(p => !ids.includes(p.id) || hasStripePersonDetails(p));
            filledInDirectors = null;
        }
        const isFilledIn = stakeholders !== 'one-person' && currentBody.persons.length === 0 && registeredDirectors.length > 0;
        if (isFilledIn) {
            currentBody.persons = createStripeDirectors({ ...administrators, directors: registeredDirectors });
            filledInDirectors = { companyNumber, ids: currentBody.persons.map(p => p.id) };
        }
        await show({
            components: [
                AsyncComponent(() => import('./StripePersonsView.vue'), {
                    draft: currentBody,
                    company,
                    stakeholders,
                    suggestions: stakeholders === 'one-person'
                        ? []
                        : getStripePersonSuggestions(administrators),
                    isFilledIn,
                    nextHandler: stakeholders === 'one-person' ? showBankAccount : showRepresentative,
                }),
            ],
        });
    };
    const showActivity = () => show({
        components: [
            AsyncComponent(() => import('./StripeActivityView.vue'), {
                draft: currentDraft,
                company,
                isLastStep: !hasPersonsAndBankAccount,
                nextHandler: hasPersonsAndBankAccount ? (stakeholders ? showPersons : showBankAccount) : () => create(currentBody),
            }),
        ],
    });
    const showPaymentMethods = () => show({
        components: [
            AsyncComponent(() => import('./StripePaymentMethodsView.vue'), {
                draft: currentBody,
                defaultMethods: StripePaymentMethodHelper.getDefaults(company.address?.country ?? organization.value.address.country),
                nextHandler: showActivity,
            }),
        ],
    });
    await show({
        components: [
            AsyncComponent(() => import('./StripeWebsiteView.vue'), { draft: currentBody, nextHandler: showPaymentMethods }),
        ],
    });
}

async function shouldNavigateAway() {
    if (saving.value) {
        // Otherwise the next step still opens after closing the steps
        return false;
    }
    // The draft only starts after this step
    if (companies.value.length || !hasNewCompanyChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({ title: $t('%A0'), confirmText: $t('%4X') });
}

defineExpose({ shouldNavigateAway });
</script>
