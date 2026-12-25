<template>
    <STToolbar :behind-keyboard="behindKeyboard">
        <template #left>
            <slot name="left" />
        </template>
        <template #right>
            <div v-if="$slots.toolbar" class="editor-button-bar">
                <slot name="toolbar" />
            </div>
            <STButton v-else-if="showCancel" variant="secondary" @click="$emit('cancel')">
                {{ cancelText }}
            </STButton>
            <STViewActionButton ref="actionButton" :action="action" placement="toolbar" :loading="loading" :disabled="disabled" data-testid="save-button" />
        </template>
    </STToolbar>
</template>

<script lang="ts" setup>
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STViewActionButton from '@stamhoofd/ui/actions/STViewActionButton.vue';
import type { ViewAction } from '@stamhoofd/ui/actions/viewAction';
import { computed, useTemplateRef } from 'vue';
import STToolbar from '@stamhoofd/ui/navigation/STToolbar.vue';

/** The toolbar of SaveView, which places it below the view or inside main. */
defineProps<{
    action: ViewAction;
    behindKeyboard?: boolean;
    showCancel: boolean;
    cancelText: string | null;
    loading: boolean;
    disabled: boolean;
}>();

defineEmits<{ cancel: [] }>();

const actionButton = useTemplateRef<InstanceType<typeof STViewActionButton>>('actionButton');

defineExpose({
    isDisabled: computed(() => actionButton.value?.isDisabled ?? false),
});
</script>
