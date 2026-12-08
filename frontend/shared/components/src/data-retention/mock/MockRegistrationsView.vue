<template>
    <SaveView title="Inschrijvingen" :disabled="false" @save="() => {}">
        <h1>Inschrijvingen</h1>
        <p>Na de termijn wordt een inschrijving verwijderd, met haar antwoorden. Aanrekeningen en betalingen volgen hun eigen termijn. De termijn start op het einde van de inschrijving: bij uitschrijving, of anders op het einde van de groep of het werkjaar.</p>

        <hr>
        <h2>Alle inschrijvingen</h2>
        <p>Deze termijn geldt voor elke inschrijving, tenzij je hieronder een kortere termijn kiest.</p>
        <STInputBox title="Verwijderen na">
            <DataRetentionMonthsInput v-model="base" />
        </STInputBox>

        <hr>
        <h2>Sneller verwijderen</h2>
        <p>Vink aan wat sneller verwijderd moet worden dan alle inschrijvingen.</p>
        <STList>
            <MockOverrideRow v-model="events" name="Activiteiten" :base-label="baseLabel" override-label="Sneller verwijderen" :start-months="60" />
            <MockOverrideRow v-model="waitingLists" name="Wachtlijsten" :base-label="baseLabel" override-label="Sneller verwijderen" :start-months="24" />
            <MockOverrideRow v-model="invitations" name="Uitnodigingen" :base-label="baseLabel" override-label="Sneller verwijderen" keeps="Vanaf de dag dat de uitnodiging aangemaakt werd." :start-months="12" />
        </STList>

        <template v-if="platform">
            <hr>
            <h2>Per soort activiteit</h2>
            <p>Vink aan welke soorten activiteiten nog sneller verwijderd moeten worden.</p>
            <STList>
                <MockOverrideRow v-for="type of types" :key="type.id" v-model="type.months" :name="type.name" :base-label="typeBaseLabel" override-label="Sneller verwijderen" :start-months="36" />
            </STList>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { computed, reactive, ref } from 'vue';

import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import SaveView from '#navigation/SaveView.vue';
import DataRetentionMonthsInput from '../DataRetentionMonthsInput.vue';
import MockOverrideRow from './MockOverrideRow.vue';

const props = withDefaults(defineProps<{
    platform?: boolean;
}>(), {
    platform: false,
});

function label(months: number | null) {
    if (months === null) {
        return '';
    }
    return months % 12 === 0 ? `${months / 12} jaar` : `${months} maanden`;
}

const base = ref<number | null>(120);
const events = ref<number | null>(props.platform ? null : 60);
const waitingLists = ref<number | null>(24);
const invitations = ref<number | null>(12);
const types = reactive([
    { id: 'camp', name: 'Kamp', months: null as number | null },
    { id: 'weekend', name: 'Weekend', months: null as number | null },
    { id: 'daytrip', name: 'Daguitstap', months: null as number | null },
    { id: 'other', name: 'Andere activiteit', months: 60 as number | null },
]);

const baseLabel = computed(() => `Zoals alle inschrijvingen (${label(base.value)})`);
const typeBaseLabel = computed(() => events.value === null ? baseLabel.value : `Zoals activiteiten (${label(events.value)})`);
</script>
