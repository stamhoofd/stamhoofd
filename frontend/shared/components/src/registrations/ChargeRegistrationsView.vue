<template>
    <ChargeView
        :selection="selection"
        count-endpoint-path="/registrations/count"
        charge-endpoint-path="/admin/charge-registrations"
        :get-description="getDescription"
        :get-confirmation-text="getConfirmationText"
    />
</template>

<script lang="ts" setup>
import type { CountFilteredRequest } from '@stamhoofd/structures';
import ChargeView from '../views/ChargeView.vue';

defineProps<{
    selection: CountFilteredRequest;
}>();

function getDescription({ count }: { count: number }) {
    if (count === 1) {
        return $t('%Cf');
    }

    return $t('%1IN', { count: count.toString() });
}

function getConfirmationText({ total, count }: { total: string; count: number }) {
    if (count === 1) {
        return $t('%Ch', { total });
    }

    return $t('%1IO', { total, count: count.toString() });
}
</script>
