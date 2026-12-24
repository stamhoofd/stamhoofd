<template>
    <STMessageBox v-if="registeredCompany === null" variant="warning" size="small">
        {{ $t('We vinden dit ondernemingsnummer niet in de KBO. Kijk het na. Pas opgericht? Probeer het dan over enkele dagen opnieuw.') }}
    </STMessageBox>
    <STMessageBox v-else-if="!registeredCompany.isActive" variant="warning" size="small">
        {{ $t('{name} is stopgezet volgens de KBO. Kijk je ondernemingsnummer na.', { name: registeredCompany.fullName || registeredCompany.companyNumber }) }}
    </STMessageBox>
    <STMessageBox v-else-if="isDifferent" size="small">
        {{ description }}
        <template #button>
            <STButton variant="outline" size="small" data-testid="use-registered-company" @click="emit('fillIn', registeredCompany)">
                {{ $t('Overnemen') }}
            </STButton>
        </template>
    </STMessageBox>
</template>

<script setup lang="ts">
import type { RegisteredCompany } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';

/**
 * What the company register (KBO) knows about a company number, with a button to use that data.
 */
const props = defineProps<{
    /** Null when the number doesn't exist. */
    registeredCompany: RegisteredCompany | null;
    /** Whether something else is filled in. */
    isDifferent: boolean;
}>();

const emit = defineEmits<{ fillIn: [registeredCompany: RegisteredCompany] }>();

const description = computed(() => {
    if (!props.registeredCompany) {
        return '';
    }
    const { fullName, address, updatedAt } = props.registeredCompany;
    const company = [fullName, address?.shortString()].filter(Boolean).join(', ');
    return updatedAt
        ? $t('Gevonden in de KBO: {company} (gegevens van {date}).', { company, date: Formatter.date(updatedAt, true) })
        : $t('Gevonden in de KBO: {company}.', { company });
});
</script>
