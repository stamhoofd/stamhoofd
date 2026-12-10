<template>
    <SaveView title="Documenten" :disabled="false" @save="() => {}">
        <h1>Documenten</h1>
        <p>Na de termijn wordt een document verwijderd. De termijn start op het einde van het jaar waarvoor het document gemaakt werd, of anders op de dag dat het document aangemaakt werd.</p>

        <hr>
        <h2>Fiscale attesten</h2>
        <p>Fiscale attesten moeten wettelijk minstens 10 jaar bewaard worden.</p>
        <STInputBox title="Verwijderen na">
            <DataRetentionMonthsInput v-model="fiscal" />
        </STInputBox>

        <hr>
        <h2>Andere documenten</h2>
        <p>Bijvoorbeeld deelnameattesten.</p>
        <STInputBox title="Verwijderen na">
            <DataRetentionMonthsInput v-model="other" />
        </STInputBox>
    </SaveView>
</template>

<script lang="ts" setup>
import { ref } from 'vue';

import STInputBox from '#inputs/STInputBox.vue';
import SaveView from '#navigation/SaveView.vue';
import DataRetentionMonthsInput from '../DataRetentionMonthsInput.vue';

const fiscal = ref<number | null>(120);
const other = ref<number | null>(120);
</script>
