<template>
    <LoadingViewTransition :loading="loading" :error-box="loadError">
        <div class="st-view" data-testid="belcotax-settings-view">
            <STNavigationBar :title="$t('Belcotax')" />

            <main>
                <h1>{{ $t('Belcotax') }}</h1>
                <p>{{ $t('Stamhoofd stuurt je fiscale attesten automatisch door naar Belcotax. Om te koppelen meldt een wettelijk vertegenwoordiger van de onderneming zich aan bij FOD Financiën, met itsme of eID.') }}</p>

                <STErrorsDefault :error-box="errors.errorBox" />

                <p v-if="companies.length === 0" class="info-box">
                    {{ $t('Er is nog geen onderneming met een ondernemingsnummer. Vul het ondernemingsnummer in bij de algemene instellingen.') }}
                </p>

                <BelcotaxConnectionBox
                    v-for="item of companies"
                    :key="item.company.id"
                    :title="item.company.fullName || $t('Onderneming zonder naam')"
                    :company-number="item.companyNumber"
                    :connection="item.connection"
                    :connecting="connecting === item.company.id"
                    :disabled="connecting !== null"
                    @connect="connect(item.company)"
                />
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
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import type { Company } from '@stamhoofd/structures';
import type { BelcotaxConnection } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { getBelcotaxCompanyNumber } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { computed, onMounted, ref } from 'vue';

const errors = useErrors();
const organization = useRequiredOrganization();
const belcotax = useBelcotaxConnect();

const connections = ref<BelcotaxConnection[]>([]);
const loading = ref(true);
const loadError = ref<ErrorBox | null>(null);
const connecting = ref<string | null>(null);

// FOD Financiën only knows companies by their KBO number
const companies = computed(() => organization.value.meta.companies.flatMap((company) => {
    const companyNumber = getBelcotaxCompanyNumber(company);
    if (!companyNumber) {
        return [];
    }
    return [{
        company,
        companyNumber,
        connection: connections.value.find(c => c.companyNumber === companyNumber) ?? null,
    }];
}));

async function load() {
    try {
        connections.value = await belcotax.loadConnections();
    } catch (e) {
        loadError.value = new ErrorBox(e);
    }
    loading.value = false;
}

async function connect(company: Company) {
    if (connecting.value) {
        return;
    }
    connecting.value = company.id;
    errors.errorBox = null;

    try {
        // Keeps the button loading until the browser leaves for FOD Financiën
        await belcotax.connect({ companyId: company.id });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    connecting.value = null;
}

onMounted(() => {
    // Completes a new connection, so the list is only loaded afterwards
    belcotax.checkResult()
        .catch(reportCaughtException('browser.dashboard.belcotax_settings_view'))
        .then(load)
        .catch(reportCaughtException('browser.dashboard.belcotax_settings_view'));
});
</script>
