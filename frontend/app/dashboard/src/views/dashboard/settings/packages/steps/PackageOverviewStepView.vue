<template>
    <SaveView :loading="loading" :error-box="errors.errorBox" data-submit-last-field :disabled="!acceptTerms" :title="$t(`%YI`)" :action="{ type: 'next' }" @save="goNext">
        <h1>{{ $t('%YI') }}</h1>
        <p>
            <I18nComponent :t="$t('%1Sr')">
                <template #button="{content}">
                    <a :href="'https://'+ LocalizedDomains.marketing +'/prijzen'" class="inline-link" target="_blank">
                        {{ content }}
                    </a>
                </template>
            </I18nComponent>
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList>
            <STPackageRow v-for="pack of model.packages" :key="pack.id" :pack="pack" />
            <STListItem v-if="model.checkout.purchases.credits" left-align="center">
                <template #left>
                    <STThumbnail size="large" icon="ticket" />
                </template>
                <STListItemTitle :title="$t('{price} credits', { price: formatPrice(model.checkout.purchases.credits) })" />
                <STSecondaryText v-if="creditsDescription" :label="creditsDescription" />
                <template #right>
                    <STPrice :label="formatPrice(model.checkout.purchases.credits)" />
                </template>
            </STListItem>
        </STList>

        <STInputBox :error-box="errors.errorBox" error-fields="terms" class="max">
            <Checkbox v-model="acceptTerms">
                <I18nComponent :t="$t('%1SS')">
                    <template #button="{content}">
                        <a :href="'https://'+ LocalizedDomains.marketing +'/terms/algemene-voorwaarden'" target="_blank" class="inline-link">
                            {{ content }}
                        </a>
                    </template>
                </I18nComponent>
            </Checkbox>
        </STInputBox>
    </SaveView>
</template>

<script lang="ts" setup>
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import STPackageRow from '@stamhoofd/components/packages/STPackageRow.vue';
import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import { CreditPurposeHelper } from '@stamhoofd/structures/billing/CreditBalance.js';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STPrice from '@stamhoofd/ui/typography/STPrice.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { ref } from 'vue';
import type { OrganizationCheckoutViewModel } from '../OrganizationCheckoutViewModel';

const props = withDefaults(
    defineProps<{
        model: OrganizationCheckoutViewModel;
        saveHandler: (navigate: NavigationActions) => Promise<void>;
    }>(), {
    },
);

const errors = useErrors();
const creditsDescription = CreditPurposeHelper.getDescription(props.model.checkout.purchases.creditPurposes);
const loading = ref(false);

const navigate = useNavigationActions();
const acceptTerms = ref(false);

async function goNext() {
    if (loading.value) {
        return;
    }

    loading.value = true;
    errors.errorBox = null;

    try {
        // Check packages are fine (throws if renew or activation is not possible)
        props.model.validate();

        // todo: validate and modify checkout
        await props.saveHandler(navigate);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        loading.value = false;
    }
}

</script>
