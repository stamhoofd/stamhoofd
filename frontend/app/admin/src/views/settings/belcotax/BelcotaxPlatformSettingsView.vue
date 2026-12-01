<template>
    <LoadingViewTransition :loading="loading" :error-box="loadError">
        <div class="st-view" data-testid="belcotax-settings-view">
            <STNavigationBar :title="$t('Belcotax')" />

            <main>
                <h1>{{ $t('Belcotax') }}</h1>
                <p>{{ $t('Deze koppeling wordt gebruikt voor de fiscale attesten van feitelijke verenigingen, die zelf geen ondernemingsnummer hebben.') }}</p>

                <STErrorsDefault :error-box="errors.errorBox" />

                <BelcotaxConnectionBox
                    v-for="connection of connections"
                    :key="connection.id"
                    :title="platform.config.name"
                    :company-number="connection.companyNumber"
                    :connection="connection"
                    :connecting="connecting === connection.companyNumber"
                    :disabled="connecting !== null"
                    @connect="connect(connection.companyNumber)"
                />

                <template v-if="connections.length === 0">
                    <hr>
                    <h2>{{ $t('Onderneming koppelen') }}</h2>
                    <p>{{ $t('Een wettelijk vertegenwoordiger van de onderneming meldt zich aan bij FOD Financiën, met itsme of eID.') }}</p>

                    <form data-testid="belcotax-platform-connect-form" @submit.prevent="connectNew">
                        <CompanyNumberInput v-model="companyNumber" :country="Country.Belgium" :validator="errors.validator" :required="true" />

                        <p class="style-button-bar">
                            <LoadingButton :loading="connecting !== null">
                                <button class="button primary" type="submit" data-testid="belcotax-connect" :disabled="connecting !== null">
                                    <span>{{ $t('Koppelen') }}</span>
                                    <span class="icon external" />
                                </button>
                            </LoadingButton>
                        </p>
                    </form>
                </template>
            </main>
        </div>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import BelcotaxConnectionBox from '@stamhoofd/components/belcotax/BelcotaxConnectionBox.vue';
import { useBelcotaxConnect } from '@stamhoofd/components/belcotax/useBelcotaxConnect.ts';
import LoadingViewTransition from '@stamhoofd/components/containers/LoadingViewTransition.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import CompanyNumberInput from '@stamhoofd/components/inputs/CompanyNumberInput.vue';
import LoadingButton from '@stamhoofd/components/navigation/LoadingButton.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import type { BelcotaxConnection } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { Country } from '@stamhoofd/types/Country';
import { onMounted, ref } from 'vue';

const errors = useErrors();
const platform = usePlatform();
const belcotax = useBelcotaxConnect();

const connections = ref<BelcotaxConnection[]>([]);
const loading = ref(true);
const loadError = ref<ErrorBox | null>(null);
const connecting = ref<string | null>(null);
const companyNumber = ref<string | null>(null);

async function load() {
    try {
        connections.value = await belcotax.loadConnections();
    } catch (e) {
        loadError.value = new ErrorBox(e);
    }
    loading.value = false;
}

async function connectNew() {
    errors.errorBox = null;
    if (!await errors.validator.validate() || !companyNumber.value) {
        return;
    }
    await connect(companyNumber.value);
}

async function connect(number: string) {
    if (connecting.value) {
        return;
    }
    connecting.value = number;
    errors.errorBox = null;

    try {
        // Keeps the button loading until the browser leaves for FOD Financiën
        await belcotax.connect({ companyNumber: number });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    connecting.value = null;
}

onMounted(() => {
    // Completes a new connection, so the list is only loaded afterwards
    belcotax.checkResult()
        .catch(reportCaughtException('browser.admin.belcotax_settings_view'))
        .then(load)
        .catch(reportCaughtException('browser.admin.belcotax_settings_view'));
});
</script>
