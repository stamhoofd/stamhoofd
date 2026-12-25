<template>
    <div class="email-addresses">
        <EmailAddress v-for="email of uniqueArray(emails)" :key="email" :email="email" />
    </div>
</template>

<script setup lang="ts">
import { Formatter } from '@stamhoofd/utility';
import EmailAddress from './EmailAddress.vue';

/** One or more email addresses below each other, as the value of an STDefinitionListItem. */
defineProps<{
    emails: string[];
}>();

// Contains the same address twice when someone filled it in twice
const uniqueArray = Formatter.uniqueArray.bind(Formatter);
</script>

<style lang="scss" scoped>
.email-addresses {
    display: flex;
    flex-direction: column;
    gap: 4px;
}
</style>
