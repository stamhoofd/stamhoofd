<template>
    <div>
        <STInputBox error-fields="type" :error-box="errorBox">
            <div class="illustration-radio-container">
                <label class="illustration-radio-box">
                    <div>
                        <Radio v-model="hasCompany" :value="true" />
                    </div>
                    <figure>
                        <img src="~@stamhoofd/assets/images/illustrations/company.svg">
                    </figure>
                    <h3>{{ $t('%1KW') }}</h3>
                </label>

                <label class="illustration-radio-box">
                    <div>
                        <Radio v-model="hasCompany" :value="false" />
                    </div>
                    <figure>
                        <img src="~@stamhoofd/assets/images/illustrations/user.svg">
                    </figure>
                    <h3>{{ $t('%1J8') }}</h3>
                </label>
            </div>
        </STInputBox>

        <template v-if="customer.company">
            <OrganizationCompanyInputBox ref="companyInput" :validator="validator" :company="customer.company" :is-new="false" @patch:company="addPatch({ company: $event })" />

            <template v-if="companyWithContectPreferred || !!firstName || !!lastName || !!phone || !!email">
                <STInputBox error-fields="firstName,lastName" :error-box="errorBox" :title="$t(`%1Kl`)">
                    <div class="input-group">
                        <div>
                            <input v-model="firstName" class="input" type="text" autocomplete="given-name" :placeholder="$t(`%1MT`)">
                        </div>
                        <div>
                            <input v-model="lastName" class="input" type="text" autocomplete="family-name" :placeholder="$t(`%1MU`)">
                        </div>
                    </div>

                    <template #right>
                        <button v-tooltip="$t('%1Kk')" type="button" class="button icon trash small" @click="removeContact" />
                    </template>
                </STInputBox>

                <EmailInput v-model="email" :validator="validator" autocomplete="email" :required="false" :title="$t(`%1FK`)" :placeholder="$t(`%14p`)" />
                <PhoneInput v-model="phone" :validator="validator" autocomplete="tel" :required="false" :title="$t(`%18Z`)" :placeholder="$t(`%14p`)" />
            </template>
            <button v-else type="button" class="button text" @click="enableContact">
                <span class="icon add" />
                <span>{{ $t('%1Kl') }}</span>
            </button>
        </template>
        <template v-else>
            <STInputBox error-fields="firstName,lastName" :error-box="errorBox" :title="$t(`%1Os`)">
                <div class="input-group">
                    <div>
                        <input v-model="firstName" class="input" type="text" autocomplete="given-name" :placeholder="$t(`%1MT`)">
                    </div>
                    <div>
                        <input v-model="lastName" class="input" type="text" autocomplete="family-name" :placeholder="$t(`%1MU`)">
                    </div>
                </div>
            </STInputBox>

            <EmailInput v-model="email" :validator="validator" autocomplete="email" :required="false" :title="$t(`%1FK`)" :placeholder="$t(`%14p`)" />
            <PhoneInput v-model="phone" :validator="validator" autocomplete="tel" :required="false" :title="$t(`%18Z`)" :placeholder="$t(`%14p`)" />
        </template>
    </div>
</template>

<script lang="ts" setup>
import EmailInput from '#inputs/EmailInput.vue';
import type { ErrorBox } from '#errors/ErrorBox.ts';
import PhoneInput from '#inputs/PhoneInput.vue';
import STInputBox from '#inputs/STInputBox.vue';
import { useEmitPatch } from '#hooks/useEmitPatch.ts';
import type { Validator } from '#errors/Validator.ts';
import type { PaymentCustomer } from '@stamhoofd/structures';
import { SimpleError } from '@stamhoofd/common-errors';
import { Company } from '@stamhoofd/structures';
import { computed, ref, useTemplateRef, watch } from 'vue';
import OrganizationCompanyInputBox from '#organizations/components/OrganizationCompanyInputBox.vue';

const props = withDefaults(defineProps<{
    customer: PaymentCustomer;
    validator: Validator;
    errorBox?: ErrorBox | null;
}>(), {
    errorBox: null,
});

const emit = defineEmits(['patch:customer']);
const { addPatch } = useEmitPatch<PaymentCustomer>(props, emit, 'customer');
const companyWithContectPreferred = ref(false);
const companyInput = useTemplateRef('companyInput');

function enableContact() {
    companyWithContectPreferred.value = true;
}

function removeContact() {
    companyWithContectPreferred.value = false;
    firstName.value = null;
    lastName.value = null;
    phone.value = null;
    email.value = null;
}

const hasCompany = computed({
    get: () => !!props.customer.company,
    set: (enabled: boolean) => {
        if (enabled === !!props.customer.company) {
            return;
        }
        if (enabled) {
            addPatch({
                // Null means an unincorporated association
                company: Company.create({ companyNumber: '' }),
            });
        } else {
            addPatch({
                company: null,
            });
        }
    },
});

const firstName = computed({
    get: () => props.customer.firstName ?? '',
    set: (firstName: string | null) => {
        addPatch({
            firstName: firstName || null,
        });
    },
});

const lastName = computed({
    get: () => props.customer.lastName ?? '',
    set: (lastName: string | null) => {
        addPatch({
            lastName: lastName || null,
        });
    },
});

const email = computed({
    get: () => props.customer.email ?? '',
    set: (email: string | null) => {
        addPatch({
            email: email || null,
        });
    },
});

const phone = computed({
    get: () => props.customer.phone ?? '',
    set: (phone: string | null) => {
        addPatch({
            phone: phone || null,
        });
    },
});

// The VAT number of the customer decides whether VAT is reverse charged, so we already need it before saving
watch([() => companyInput.value?.registeredCompany, () => props.customer.company], ([registered, company]) => {
    if (!registered?.isActive || company?.companyNumber !== registered.companyNumber) {
        return;
    }
    if (registered.hasVATNumber && !company.VATNumber) {
        addPatch({ company: Company.patch({ id: company.id, VATNumber: 'BE' + registered.companyNumber }) });
    } else if (!registered.hasVATNumber && company.VATNumber) {
        // No longer liable for VAT
        addPatch({ company: Company.patch({ id: company.id, VATNumber: null }) });
    }
});

/**
 * Ask which data is right when the company register (KBO) says something else. Call it when everything is valid.
 * Throws when the company number doesn't exist.
 */
async function confirmDifferences(): Promise<boolean> {
    if (!companyInput.value) {
        return true;
    }
    const isConfirmed = await companyInput.value.confirmDifferences();
    if (!isConfirmed && companyInput.value?.registeredCompany === null) {
        throw new SimpleError({
            code: 'company_not_found',
            message: 'Company not found in the company register',
            human: $t('%aKM'),
            field: 'companyNumber',
        });
    }
    return isConfirmed;
}

defineExpose({ confirmDifferences });
</script>
