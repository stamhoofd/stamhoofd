<template>
    <STMessageBox variant="warning" size="small">
        {{ $t('Deze gegevens zijn nog niet volledig.') }}
        <template #button>
            <STButton variant="outline" size="small" icon="edit" data-testid="complete-person" @click="emit('edit')">
                {{ $t('Aanvullen') }}
            </STButton>
        </template>
    </STMessageBox>
</template>

<script lang="ts" setup>
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';

const emit = defineEmits<{
    edit: [];
}>();
</script>
