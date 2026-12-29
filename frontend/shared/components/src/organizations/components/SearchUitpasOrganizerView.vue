<template>
    <div class="st-view search-organization-view">
        <STNavigationBar :title="title" />

        <main>
            <h1>{{ title }}</h1>
            <STErrorsDefault :error-box="errors.errorBox" />

            <form class="search-box input-icon-container icon search small gray" @submit.prevent>
                <input ref="input" :value="name" :autofocus="true" class="input" name="search" inputmode="search" type="search" enterkeyhint="search" autocorrect="off" autocomplete="off" :spellcheck="false" autocapitalize="off" :placeholder="$t('%1Ca')" @input="onInput">
            </form>

            <Spinner v-if="loadingResults || (loadingAfterOrganizerSelect && !selectedOrganizerId)" class="gray center" />
            <STList v-else>
                <STListItem v-for="organizer in results" :key="organizer.id" :selectable="true" @click="doSelectOrganizer(organizer)">
                    <h2>{{ organizer.name }}</h2>
                    <template #right>
                        <Spinner v-if="loadingAfterOrganizerSelect && (organizer.id === selectedOrganizerId)" class="gray center" />
                        <span v-else class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>
            <p v-if="!loadingResults && results.length === 0 && name" class="info-box">
                {{ $t('%1Cb') }}
            </p>
        </main>
    </div>
</template>

<script setup lang="ts">
import { reportBrowserException } from '#errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { ErrorBox } from '#errors/ErrorBox.ts';
import type { NavigationActions } from '#types/NavigationActions.ts';
import Spinner from '#Spinner.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useContext } from '#hooks/useContext.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useNavigationActions } from '#types/NavigationActions.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { UitpasOrganizerResponse } from '@stamhoofd/structures';
import { UitpasOrganizersResponse } from '@stamhoofd/structures';
import { throttle } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { ref, watch } from 'vue';

const props = withDefaults(
    defineProps<{
        title?: string;
        selectOrganizer: (uitpasOrganizerResponse: UitpasOrganizerResponse, navigation: NavigationActions) => Promise<void> | void;
    }>(), {
        title: () => $t('%1Cc'),
    },
);

const context = useContext();
const navigationActions = useNavigationActions();
const loadingResults = ref(false);
const name = ref('');
/** Not `v-model`: that waits until the keyboard finishes the word, on Android sometimes only during a tap on a result. */
const onInput = (event: Event) => {
    name.value = (event.target as HTMLInputElement).value;
};
const results = ref([]) as Ref<UitpasOrganizerResponse[]>;
const owner = useRequestOwner();
const errors = useErrors();

let lastName = '';
let counter = 0;

const loadingAfterOrganizerSelect = ref(false);
const selectedOrganizerId = ref('');

const updateResults = async () => {
    const n = name.value;
    const cachedCount = counter;

    if (n.length === 0) {
        results.value = [];
        loadingResults.value = false;
        return;
    }
    loadingResults.value = true;

    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/organization/search-uitpas-organizers',
            query: { name: n },
            decoder: UitpasOrganizersResponse as Decoder<UitpasOrganizersResponse>,
            owner,
        });

        if (cachedCount !== counter) {
            // A new request have started already
            return;
        }
        results.value = response.data.member;
    } catch (e) {
        if (cachedCount !== counter) {
            // A new request have started already
            return;
        }
        if (!Request.isAbortError(e)) {
            reportBrowserException('browser.components.search_uitpas_organizer_view', e);
            console.error(e);
            Toast.fromError(e).show();
        }
        results.value = [];
    }

    if (cachedCount !== counter) {
        // A new request have started already
        return;
    }
    loadingResults.value = false;
};

const throttleUpdateResults = throttle(updateResults, 500);

const startUpdateResults = async () => {
    const value = name.value;
    if (value === lastName) {
        return;
    }
    lastName = value;
    loadingResults.value = true;
    counter += 1;

    Request.cancelAll(owner);

    if (value.length === 0) {
        results.value = [];
        loadingResults.value = false;
        return;
    }
    throttleUpdateResults();
};

watch(name, startUpdateResults);

async function doSelectOrganizer(organizer: UitpasOrganizerResponse) {
    errors.errorBox = null;
    loadingAfterOrganizerSelect.value = true;
    selectedOrganizerId.value = organizer.id;
    try {
        await props.selectOrganizer(organizer, navigationActions);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        loadingAfterOrganizerSelect.value = false;
    }
}

</script>

<style lang="scss">
.search-organization-view {
    .search-box {
        margin: 15px 0;
    }
}
</style>
