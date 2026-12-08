<template>
    <SaveView title="Leden" :disabled="false" @save="() => {}">
        <h1>Leden</h1>
        <p>Bij anonimiseren verdwijnen de naam, contactgegevens en antwoorden van een lid. Enkel de postcode en het geboortejaar blijven bewaard. De termijn start op het einde van de laatste inschrijving.</p>

        <STInputBox title="Anonimiseren na">
            <DataRetentionMonthsInput v-model="anonymize" />
        </STInputBox>

        <Checkbox v-model="deleteEnabled">
            Leden volledig verwijderen
        </Checkbox>
        <STInputBox v-if="deleteEnabled" title="Volledig verwijderen na">
            <DataRetentionMonthsInput v-model="deleteAfter" />
        </STInputBox>
        <p v-else class="style-description-small">
            Nooit. Inschrijvingen, aansluitingen en documenten blijven bij het geanonimiseerde lid.
        </p>

        <hr>
        <h2>Sneller wissen</h2>
        <p>Vink aan wat sneller gewist moet worden dan de termijn van anonimiseren. Die termijn start vanaf het einde van de laatste inschrijving waarvoor het gegeven gevraagd werd.</p>

        <STList>
            <STListItem v-for="field of fields" :key="field.id" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox :model-value="field.months !== null" @update:model-value="field.months = $event ? 24 : null" />
                </template>
                <h3 class="style-title-list">
                    {{ field.name }}
                </h3>
                <p v-if="field.months === null" class="style-description-small">
                    Zoals anonimiseren ({{ anonymizeLabel }}).{{ 'keeps' in field ? ' ' + field.keeps : '' }}
                </p>
                <p v-else class="style-description-small">
                    Sneller wissen.{{ 'keeps' in field ? ' ' + field.keeps : '' }}
                </p>
                <template v-if="field.months !== null" #right>
                    <DataRetentionMonthsInput v-model="field.months" />
                </template>
            </STListItem>
        </STList>

        <hr>
        <h2>Vragenlijsten</h2>
        <STList>
            <STListItem v-for="field of questionnaires" :key="field.id" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox :model-value="field.months !== null" @update:model-value="field.months = $event ? 24 : null" />
                </template>
                <h3 class="style-title-list">
                    {{ field.name }}
                </h3>
                <p v-if="field.months === null" class="style-description-small">
                    Zoals anonimiseren ({{ anonymizeLabel }}).{{ 'keeps' in field ? ' ' + field.keeps : '' }}
                </p>
                <p v-else class="style-description-small">
                    Sneller wissen.{{ 'keeps' in field ? ' ' + field.keeps : '' }}
                </p>
                <template v-if="field.months !== null" #right>
                    <DataRetentionMonthsInput v-model="field.months" />
                </template>
            </STListItem>
        </STList>

        <p class="info-box">
            Vragenlijsten van een groep stel je in bij die vragenlijst, in de instellingen van de groep.
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import { computed, reactive, ref } from 'vue';

import Checkbox from '#inputs/Checkbox.vue';
import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import SaveView from '#navigation/SaveView.vue';
import DataRetentionMonthsInput from './DataRetentionMonthsInput.vue';

const anonymize = ref<number | null>(60);
const deleteEnabled = ref(false);
const deleteAfter = ref<number | null>(120);

const anonymizeLabel = computed(() => anonymize.value && anonymize.value % 12 === 0 ? `${anonymize.value / 12} jaar` : `${anonymize.value} maanden`);

const fields = reactive([
    { id: 'financialSupport', name: 'Financiële ondersteuning', months: null as number | null },
    { id: 'gender', name: 'Geslacht', months: null as number | null },
    { id: 'birthDay', name: 'Geboortedatum', months: null as number | null, keeps: 'Het geboortejaar blijft bewaard.' },
    { id: 'nationalRegisterNumber', name: 'Rijksregisternummer', months: 24 as number | null },
    { id: 'parents', name: 'Ouders', months: null as number | null },
    { id: 'phone', name: 'Telefoonnummer', months: null as number | null },
    { id: 'email', name: 'E-mailadres', months: null as number | null },
    { id: 'address', name: 'Adres', months: null as number | null, keeps: 'De postcode blijft bewaard.' },
    { id: 'emergencyContacts', name: 'Noodcontactpersonen', months: null as number | null },
    { id: 'uitpasNumber', name: 'UiTPAS-nummer', months: 24 as number | null },
]);

const questionnaires = reactive([
    { id: 'steekkaart', name: 'Steekkaart', months: null as number | null },
    { id: 'totem', name: 'Totem', months: null as number | null },
]);
</script>
