<template>
    <p v-for="(stripeWarning, index) of stripeWarnings" :key="'stripe-warning-'+index" :class="stripeWarning.type + '-box'">
        {{ stripeWarning.text }}

        <a :href="$domains.getDocs('documenten-stripe-afgekeurd')" target="_blank" class="button text">
            {{ $t('%19t') }}
        </a>
    </p>
</template>

<script setup lang="ts">
import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import { useAuth } from '#hooks/useAuth.ts';
import { useContext } from '#hooks/useContext.ts';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { Decoder } from '@stamhoofd/common-encoding';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { StripeAccount } from '@stamhoofd/structures';
import { computed, ref } from 'vue';
import type { Ref } from 'vue';

const context = useContext();
const owner = useRequestOwner();
const auth = useAuth();

const stripeAccounts = ref([]) as Ref<StripeAccount[]>;
const loadingStripeAccounts = ref(false);
const stripeWarnings = computed(() => {
    return stripeAccounts.value.flatMap(a => a.warning ? [a.warning] : []);
});

loadStripeAccounts(null).catch(reportCaughtException('browser.components.stripe_warning_box'));

async function loadStripeAccounts(recheckStripeAccount: string | null) {
    if (!auth.hasFullAccess()) return;

    try {
        loadingStripeAccounts.value = true;
        if (recheckStripeAccount) {
            try {
                await context.value.authenticatedServer.request({
                    method: 'POST',
                    path: '/stripe/accounts/' + encodeURIComponent(recheckStripeAccount),
                    decoder: StripeAccount as Decoder<StripeAccount>,
                    owner,
                });
            } catch (e) {
                reportBrowserException('browser.components.stripe_warning_box', e);
                console.error(e);
            }
        }
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/stripe/accounts',
            decoder: new ArrayDecoder(StripeAccount as Decoder<StripeAccount>),
            owner,
        });
        stripeAccounts.value = response.data;

        if (!recheckStripeAccount) {
            for (const account of stripeAccounts.value) {
                try {
                    const response = await context.value.authenticatedServer.request({
                        method: 'POST',
                        path: '/stripe/accounts/' + encodeURIComponent(account.id),
                        decoder: StripeAccount as Decoder<StripeAccount>,
                        owner,
                    });
                    account.deepSet(response.data);
                } catch (e) {
                    reportBrowserException('browser.components.stripe_warning_box', e);
                    console.error(e);
                }
            }
        }
    } catch (e) {
        reportBrowserException('browser.components.stripe_warning_box', e);
        console.error(e);
    }
    loadingStripeAccounts.value = false;
}
</script>
