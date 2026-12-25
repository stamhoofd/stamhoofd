<template>
    <div class="email-addresses">
        <EmailAddress v-for="email of emails" :key="email" :email="email" />
    </div>
</template>

<script setup lang="ts">
import EmailAddress from './EmailAddress.vue';

/** One or more email addresses below each other, as the value of an STDefinitionListItem. */
defineProps<{
    emails: string[];
}>();
</script>

<style lang="scss" scoped>
.email-addresses {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
}
</style>
