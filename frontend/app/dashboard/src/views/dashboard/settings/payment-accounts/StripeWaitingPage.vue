<template>
    <div class="view stripe-waiting-page" data-testid="stripe-waiting-page">
        <STSpinner />
        <main>
            <STTitle>{{ title }}</STTitle>
            <p v-if="description">
                {{ description }}
            </p>
        </main>
    </div>
</template>

<script lang="ts" setup>
import STSpinner from '@stamhoofd/ui/feedback/STSpinner.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';

/** Shown in the new tab until Stripe opens in it. Outside of the app, so nothing global such as $t works in the template. */
defineProps<{
    /** Translated. */
    title: string;
    /** Translated: what we are doing when it takes long. */
    description?: string;
}>();
</script>

<style lang="scss" scoped>
.stripe-waiting-page {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 15px;
    min-height: 100vh;
    padding: 20px;
    box-sizing: border-box;
    text-align: center;

    > main {
        max-width: 450px;
    }
}
</style>
