<template>
    <SaveView :title="title" :loading="saving" :action="{ type: 'next' }" @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>
            {{ $t('%aIL') }}
            <template v-if="!hasOwnWebsite">
                {{ advice }}
            </template>
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList v-if="suggestions.length">
            <STRadioListItem
                v-for="suggestion of suggestions"
                :key="suggestion.url"
                v-model="selectedUrl"
                :value="suggestion.url"
                name="stripe-website"
                :title="suggestion.url.replace(/^https?:\/\//, '').replace(/\/$/, '')"
                :description="suggestion.description"
                data-testid="stripe-website"
            />
            <STRadioListItem v-model="selectedUrl" :value="null" name="stripe-website" :title="hasOwnWebsite ? $t('%aJa') : $t('%aSm')" :description="hasOwnWebsite ? $t('%aMg') : $t('%aI3')" data-testid="stripe-website">
                <UrlInput v-model="otherUrl" :label="$t('%Zr2')" :validator="errors.validator" />
            </STRadioListItem>
        </STList>
        <template v-else>
            <UrlInput v-model="otherUrl" :title="$t('%Zr2')" :validator="errors.validator" />
            <STSecondaryText :label="$t('%aJc')" />
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization';
import UrlInput from '@stamhoofd/components/inputs/UrlInput.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Sorter } from '@stamhoofd/utility';
import { ref, watch } from 'vue';
import { useStripeOnboardingStep } from './useStripeOnboarding';

const props = defineProps<{
    draft: ConnectStripeBody;
    nextHandler: () => Promise<void>;
}>();

/** Somebody with more webshops can still paste the link of an older one. */
const maximumWebshops = 3;

const title = $t('%aIY');
const organization = useRequiredOrganization();
const errors = useErrors();
const saving = ref(false);

const suggestions = getSuggestions();
const isOther = !!props.draft.website && !suggestions.some(s => s.url === props.draft.website);
/** Null for another website. */
const selectedUrl = ref<string | null | undefined>(isOther ? null : props.draft.website || (suggestions[0]?.url ?? null));
const otherUrl = ref<string | null>(isOther ? props.draft.website : null);

watch([selectedUrl, otherUrl], () => {
    props.draft.website = selectedUrl.value ?? otherUrl.value ?? '';
});

const hasOwnWebsite = !!organization.value.website;
const advice = getAdvice();

/** Older websites can be saved without https://, which Stripe could refuse. */
function normalizeUrl(url: string) {
    return (/^https?:\/\//i.test(url) ? url : 'https://' + url).replace(/\/$/, '');
}

function getSuggestions() {
    const { meta, webshops, registerUrl } = organization.value;
    const website = organization.value.website ? normalizeUrl(organization.value.website) : null;
    const list: { url: string; description: string }[] = [];

    if (website) {
        list.push({ url: website, description: $t('%aJ3') });
    }

    if (meta.packages.useMembers) {
        list.push({ url: registerUrl, description: $t('%2g') });
    }

    const openWebshops = webshops
        .filter(w => !w.isClosed())
        .sort((a, b) => Sorter.byDateValue(a.createdAt, b.createdAt))
        .slice(0, maximumWebshops);
    for (const webshop of openWebshops) {
        list.push({ url: 'https://' + webshop.getUrl(organization.value), description: $t('%aNL', { name: webshop.meta.name }) });
    }

    // The own website can be a page of Stamhoofd
    return list.filter((s, index) => index === 0 || s.url !== website);
}

function getAdvice() {
    const hasMemberPortal = organization.value.meta.packages.useMembers;
    const hasWebshops = suggestions.length > (hasMemberPortal ? 1 : 0);
    if (hasMemberPortal && hasWebshops) {
        return $t('%aHU');
    }
    return hasMemberPortal ? $t('%aQ4') : hasWebshops ? $t('%aN9') : null;
}

useStripeOnboardingStep('website', goNext, (error) => {
    errors.errorBox = new ErrorBox(error);
});

async function goNext() {
    if (saving.value) {
        return;
    }
    errors.errorBox = null;

    // The field for another website is only in the validator while it is visible
    if (!await errors.validator.validate()) {
        return;
    }
    const website = selectedUrl.value ?? otherUrl.value;
    if (!website) {
        return;
    }

    props.draft.website = website;

    saving.value = true;
    try {
        await props.nextHandler();
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}
</script>
