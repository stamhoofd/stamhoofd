<template>
    <CategorizedView :title="title" :loading="saving" :disabled="!hasChanges && !isNew" :action="action" @save="save">
        <p v-if="patched.payments.length > 1 && isNew" class="warning-box">
            {{ $t('%1J0') }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <p v-if="errors.errorBox?.hasCode('cannot_invoice_balance_item')" class="error-box selectable with-button">
            {{ $t('%ZnY') }}

            <LoadingButton class="button text" :loading="saving" @click="save({confirm: true})">
                {{ $t('%Znc') }}
            </LoadingButton>
        </p>

        <CategorizedBox icon="company" :title="$t('%5M')">
            <template #summary>
                <p class="style-description-small">
                    {{ seller.fullName }}
                </p>
            </template>

            <STList v-if="companies.length">
                <RadioListItem v-for="company of companies" :key="company.id" v-model="seller" :label="company.fullName" :value="company">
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

                    <p v-if="company.administrationEmail" class="style-description-small">
                        {{ company.administrationEmail }}
                    </p>
                </RadioListItem>
            </STList>
            <p v-else class="info-box">
                {{ $t('%eR') }}
            </p>

            <p v-if="auth.hasFullAccess()" class="style-button-bar">
                <button v-if="companies.length === 0" type="button" class="button primary" @click="editInvoiceSettings">
                    <span>{{ $t('%9H') }}</span>
                </button>
                <button v-else type="button" class="button text" @click="editInvoiceSettings">
                    <span class="icon edit" />
                    <span>{{ $t('%eT') }}</span>
                </button>
            </p>
            <p v-else class="warning-box">
                {{ $t('%Ac') }}
            </p>
        </CategorizedBox>

        <CategorizedBox v-if="isNew" icon="file" :title="$t('%Kz')">
            <template #summary>
                <p class="style-description-small">
                    {{ capitalizeFirstLetter(InvoiceTypeHelper.getName(patched.type)) }}
                </p>
            </template>

            <STList>
                <STListItem :selectable="true" element-name="label">
                    <template #left>
                        <Checkbox v-model="isReceipt" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%ZqG') }}
                    </h3>
                    <p v-if="patched.totalWithVAT === 0 && patched.items.length === 0" class="style-description-small">
                        {{ $t('%Zrc') }}
                    </p>
                    <p v-else class="style-description-small">
                        {{ $t('%ZqQ') }}
                    </p>
                </STListItem>
            </STList>

            <STInputBox error-fields="comments" :error-box="errors.errorBox" :title="$t('%YT')" class="max">
                <textarea v-model="comments" class="input" :placeholder="$t('%ZqR')" />
            </STInputBox>
        </CategorizedBox>

        <CategorizedBox icon="user" :title="$t('%1Ke')">
            <template v-if="customer" #summary>
                <template v-if="customer.company">
                    <p v-if="customer.company.VATNumber" class="style-description-small">
                        {{ customer.company.VATNumber }} {{ $t('%Gn') }}
                    </p>
                    <p v-else-if="customer.company.companyNumber" class="style-description-small">
                        {{ customer.company.companyNumber }} {{ $t('%eS') }}
                    </p>
                    <p v-else-if="customer.company.companyNumber === null" class="style-description-small">
                        {{ $t('%1CH') }}
                    </p>

                    <p v-if="customer.company.address" class="style-description-small">
                        {{ customer.company.address.shortString() }}
                    </p>

                    <p v-if="customer.company.administrationEmail" class="style-description-small">
                        {{ customer.company.administrationEmail }}
                    </p>
                </template>
                <template v-else>
                    <p v-if="customer.phone" class="style-description-small">
                        {{ customer.phone }}
                    </p>

                    <p v-if="!customer.name" class="style-description-small">
                        {{ $t('%1JF') }}
                    </p>

                    <p v-if="customer.email && customer.email !== customer.dynamicName" class="style-description-small">
                        {{ customer.email }}
                    </p>

                    <p class="style-description-small">
                        {{ $t('%1J8') }}
                    </p>
                </template>
            </template>
            <PaymentCustomerSelectionBox ref="customerBox" :validator="errors.validator" :customer="customer" :customers="suggestedCustomers" @patch:customer="addPatch({customer: $event})" />
        </CategorizedBox>

        <CategorizedBox icon="box" :title="$t('%1J2')">
            <template #summary>
                <p class="style-description-small">
                    {{ formatPrice(patched.totalWithVAT) }}
                </p>

                <p class="style-description-small">
                    {{ pluralText(patched.items.length, $t('%1Li'), $t('%1Lj')) }}
                </p>
            </template>

            <p v-if="patched.didChangeUnitPricesToCorrectRounding" class="warning-box">
                {{ $t('%1Lk') }}
            </p>
            <p v-if="patched.items.length === 0 && patched.totalWithVAT === 0" class="info-box">
                {{ $t('%Zry') }}
            </p>
            <InvoiceItemsBox :invoice="patched" />
        </CategorizedBox>
    </CategorizedView>
</template>

<script lang="ts" setup>
import type { ViewAction } from '@stamhoofd/ui/actions/viewAction';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useDismiss, usePresent } from '@stamhoofd/browser-navigation';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useContext } from '#hooks/useContext.ts';
import { useRequiredOrganization } from '#hooks/useOrganization.ts';
import { usePatch } from '#hooks/usePatch.ts';
import RadioListItem from '#inputs/RadioListItem.vue';
import CategorizedBox from '#layout/categorized-view/CategorizedBox.vue';
import CategorizedView from '#layout/categorized-view/CategorizedView.vue';

import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import PaymentCustomerSelectionBox from '#payments/components/PaymentCustomerSelectionBox.vue';
import type { Company, PaymentCustomer } from '@stamhoofd/structures';
import { Invoice, InvoiceTypeHelper } from '@stamhoofd/structures';

import type { Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray } from '@stamhoofd/common-encoding';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { computed, ref, useTemplateRef } from 'vue';
import InvoiceItemsBox from './InvoiceItemsBox.vue';
import LoadingButton from '#navigation/LoadingButton.vue';

const props = withDefaults(
    defineProps<{
        invoice: Invoice;
        isNew?: boolean;
        saveHandler?: ((invoice: Invoice) => void) | null;
        /** When it is the last step of a flow */
        action?: ViewAction;
    }>(), {
        isNew: true,
        saveHandler: null,
        action: () => ({ type: 'save' }),
    },
);

const { patched, hasChanges, addPatch, patch, reset } = usePatch(props.invoice, {
    postProcess(obj) {
        obj.calculateVAT();
        return obj;
    },
});
const errors = useErrors();
const customerBox = useTemplateRef('customerBox');
const organization = useRequiredOrganization();
const auth = useAuth();

const saving = ref(false);
const title = props.isNew ? $t('%1J4') : $t('%1J5');
const companies = computed(() => organization.value.meta.companies);
const present = usePresent();
const context = useContext();
const owner = useRequestOwner();
const dismiss = useDismiss();

const seller = computed({
    get: () => patched.value.seller,
    set: (seller: Company) => {
        addPatch({ seller });
    },
});

const isReceipt = computed({
    get: () => patched.value.isReceipt,
    set: (isReceipt: boolean) => {
        addPatch({ isReceipt });
    },
});

const comments = computed({
    get: () => patched.value.comments ?? '',
    set: (comments: string) => {
        addPatch({ comments: comments || null });
    },
});

const customer = computed({
    get: () => patched.value.customer,
    set: (customer: PaymentCustomer) => {
        addPatch(customer);
    },
});

const suggestedCustomers = computed(() => {
    return patched.value.payments.map(p => p.customer).filter(c => !!c);
});

async function save(options?: { confirm?: boolean }) {
    if (saving.value) {
        return;
    }
    saving.value = true;
    try {
        errors.errorBox = null;

        if (!await errors.validator.validate()) {
            return;
        }

        if (await customerBox.value?.confirmDifferences() === false) {
            return;
        }

        const arr = new PatchableArray() as PatchableArrayAutoEncoder<Invoice>;
        if (props.isNew) {
            arr.addPut(patched.value);
        } else {
            arr.addPatch(patch.value);
        }

        // Valid
        const response = await context.value.authenticatedServer.request({
            method: 'PATCH',
            path: '/invoices',
            body: arr,
            decoder: new ArrayDecoder(Invoice as Decoder<Invoice>),
            query: {
                confirm: options?.confirm ? true : false,
            },
            shouldRetry: true,
            owner,
        });

        const updatedValue = response.data[0];
        if (updatedValue) {
            props.invoice.deepSet(updatedValue);
            reset();
        }

        if (props.isNew) {
            Toast.success($t('%1Ll')).show();
        } else {
            Toast.success($t('%1Lm')).show();
        }

        props.saveHandler?.(props.invoice);
        await dismiss({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}

async function editInvoiceSettings() {
    await present({
        components: [
            AsyncComponent(() => import('#organizations/GeneralSettingsView.vue'), {}),
        ],
        modalDisplayStyle: 'popup',
    });
}

const shouldNavigateAway = async () => {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
};

defineExpose({
    shouldNavigateAway,
});
</script>
