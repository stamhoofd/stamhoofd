<template>
    <SaveView :title="title" :loading="creating" :save-text="$t('Doorgaan naar Stripe')" save-icon-right="arrow-right" prefer-large-button @save="create">
        <STTitle>{{ title }}</STTitle>
        <p>
            {{ $t('Stripe kijkt op je website na wat je organiseert of verkoopt. Zorg dat de pagina online staat en ingevuld is.') }}
            <template v-if="!hasOwnWebsite">
                {{ advice }}
            </template>
        </p>

        <STMessageBox class="preparation">
            <template v-if="!isNative">
                {{ $t('Stripe opent in een nieuw tabblad.') }}
            </template>
            {{ $t('Hou je identiteitsbewijs, je rekeningnummer en, als je die hebt, je statuten bij de hand.') }}
            <template #button>
                <STButton variant="outline" size="small" icon="book" :href="$domains.getDocs('stripe')" target="_blank">
                    {{ $t('Lees de gids') }}
                </STButton>
            </template>
        </STMessageBox>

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
            <STRadioListItem v-model="selectedUrl" :value="null" name="stripe-website" :title="hasOwnWebsite ? $t('Andere website') : $t('Eigen website')" :description="hasOwnWebsite ? $t('Een andere website of je Facebookpagina.') : $t('De website van je vereniging of, als je die niet hebt, je Facebookpagina.')" data-testid="stripe-website">
                <UrlInput v-model="otherUrl" :label="$t('Website')" :validator="errors.validator" />
            </STRadioListItem>
        </STList>
        <template v-else>
            <UrlInput v-model="otherUrl" :title="$t('Website')" :validator="errors.validator" />
            <STSecondaryText :label="$t('De website van je vereniging of, als je die niet hebt, je Facebookpagina. Heb je geen van beide? Maak dan eerst een webshop in Stamhoofd en kom daarna terug.')" />
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization';
import UrlInput from '@stamhoofd/components/inputs/UrlInput.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Sorter } from '@stamhoofd/utility';
import { ref } from 'vue';

const props = defineProps<{
    /** Creates the account and opens Stripe. */
    createHandler: (website: string) => Promise<void>;
}>();

/** Somebody with more webshops can still paste the link of an older one. */
const maximumWebshops = 3;

const title = $t('Wat is je website?');
const organization = useRequiredOrganization();
const errors = useErrors();
const dismiss = useDismiss();
const creating = ref(false);

const suggestions = getSuggestions();
/** Null for another website. */
const selectedUrl = ref<string | null | undefined>(suggestions[0]?.url ?? null);
const otherUrl = ref<string | null>(null);

const isNative = AppManager.shared.isNative;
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
        list.push({ url: website, description: $t('Je eigen website') });
    }

    if (meta.packages.useMembers) {
        list.push({ url: registerUrl, description: $t('Ledenportaal') });
    }

    const openWebshops = webshops
        .filter(w => !w.isClosed())
        .sort((a, b) => Sorter.byDateValue(a.createdAt, b.createdAt))
        .slice(0, maximumWebshops);
    for (const webshop of openWebshops) {
        list.push({ url: 'https://' + webshop.getUrl(organization.value), description: $t('Webshop {name}', { name: webshop.meta.name }) });
    }

    // The own website can be a page of Stamhoofd
    return list.filter((s, index) => index === 0 || s.url !== website);
}

function getAdvice() {
    const hasMemberPortal = organization.value.meta.packages.useMembers;
    const hasWebshops = suggestions.length > (hasMemberPortal ? 1 : 0);
    if (hasMemberPortal && hasWebshops) {
        return $t('Kies bij voorkeur je ledenportaal of een webshop.');
    }
    return hasMemberPortal ? $t('Kies bij voorkeur je ledenportaal.') : hasWebshops ? $t('Kies bij voorkeur een webshop.') : null;
}

async function create() {
    if (creating.value) {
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

    creating.value = true;
    try {
        await props.createHandler(website);
        await dismiss({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        creating.value = false;
    }
}

defineExpose({
    // Otherwise an error is not visible, or a second account can be created at the same time
    shouldNavigateAway: () => !creating.value,
});
</script>

<style scoped>
.preparation {
    margin-bottom: 15px;
}
</style>
