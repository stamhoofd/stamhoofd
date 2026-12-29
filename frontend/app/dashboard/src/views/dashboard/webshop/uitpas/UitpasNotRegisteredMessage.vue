<template>
    <STMessageBox class="uitpas-not-registered-message" data-testid="uitpas-not-registered-message">
        {{ count === 1
            ? $t('1 kansentarief is nog niet geregistreerd, omdat het UiTPAS-evenement pas later gekoppeld is.')
            : $t('{count} kansentarieven zijn nog niet geregistreerd, omdat het UiTPAS-evenement pas later gekoppeld is.', { count: count.toString() }) }}
        <template v-if="canRegister" #button>
            <STButton variant="outline" size="small" @click="emit('register')">
                {{ $t('Registreren bij UiTPAS') }}
            </STButton>
        </template>
    </STMessageBox>
</template>

<script lang="ts" setup>
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';

withDefaults(defineProps<{
    count: number;
    canRegister?: boolean;
}>(), {
    canRegister: true,
});

const emit = defineEmits<{ register: [] }>();
</script>

<style scoped>
.uitpas-not-registered-message {
    margin-bottom: 15px;
}
</style>
