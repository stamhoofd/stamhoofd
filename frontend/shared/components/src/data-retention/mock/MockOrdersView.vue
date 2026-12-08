<template>
    <SaveView title="Bestellingen" :disabled="false" @save="() => {}">
        <h1>Bestellingen</h1>
        <p>Bij anonimiseren verdwijnen de gegevens van de klant en de antwoorden op vragenlijsten. Producten, bedragen en de status van de bestelling blijven bewaard. De termijn start op de besteldatum, of op de datum van het afhaalmoment of evenement als die later is.</p>

        <STInputBox title="Anonimiseren na">
            <DataRetentionMonthsInput v-model="anonymize" />
        </STInputBox>

        <hr>
        <h2>Sneller wissen</h2>
        <p>Vink aan wat sneller gewist moet worden dan de termijn van anonimiseren.</p>
        <STList>
            <MockOverrideRow v-for="field of fields" :key="field.id" v-model="field.months" :name="field.name" base-label="Zoals anonimiseren (3 jaar)" :start-months="12" />
        </STList>

        <hr>
        <h2>Vragenlijsten van webshops</h2>
        <STList>
            <MockOverrideRow v-for="field of questionnaires" :key="field.id" v-model="field.months" :name="field.name" base-label="Zoals anonimiseren (3 jaar)" :start-months="12" />
        </STList>
    </SaveView>
</template>

<script lang="ts" setup>
import { reactive, ref } from 'vue';

import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import SaveView from '#navigation/SaveView.vue';
import DataRetentionMonthsInput from '../DataRetentionMonthsInput.vue';
import MockOverrideRow from './MockOverrideRow.vue';

const anonymize = ref<number | null>(36);
const fields = reactive([
    { id: 'email', name: 'E-mailadres', months: null as number | null },
    { id: 'phone', name: 'Telefoonnummer', months: 12 as number | null },
    { id: 'address', name: 'Adres', months: null as number | null },
]);
const questionnaires = reactive([
    { id: 'a', name: 'Spaghettiavond › Allergieën', months: 12 as number | null },
    { id: 'b', name: 'Kamp 2027 › Medische info', months: null as number | null },
]);
</script>
