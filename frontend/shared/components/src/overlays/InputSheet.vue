<template>
    <SaveView :title="title" :loading="saving" :save-text="saveText" :save-button-class="saveButtonClass" @save="save">
        <h1>
            {{ title }}
        </h1>
        <p v-if="description">
            {{ description }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <textarea
            v-if="props.multiline"
            ref="firstInput"
            v-model="value"
            class="input"
            :placeholder="placeholder"
            :maxlength="maxLength ?? undefined"
            autocomplete="off"
        />

        <input
            v-else
            ref="firstInput"
            v-model="value"
            class="input"
            type="text"
            :placeholder="placeholder"
            :maxlength="maxLength ?? undefined"
            autocomplete="off"
        >
    </SaveView>
</template>

<script lang="ts" setup>
import { usePop } from '@stamhoofd/browser-navigation';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { computed, ref } from 'vue';

const props = withDefaults(
    defineProps<{
        title: string;
        description?: string;
        placeholder?: string;
        defaultValue?: string;
        multiline?: boolean;
        saveText?: string;
        saveButtonClass?: string;
        maxLength?: number | null;
        saveHandler: (value: string) => Promise<void> | void;
    }>(), {
        description: '',
        placeholder: '',
        defaultValue: '',
        saveText: undefined,
        saveButtonClass: undefined,
        multiline: false,
        maxLength: null,
    });

const errors = useErrors();
const value = ref(props.defaultValue);
const saving = ref(false);
const pop = usePop();

async function save() {
    if (saving.value) {
        return;
    }
    saving.value = true;
    try {
        await props.saveHandler(value.value);
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    saving.value = false;
}

const hasChanges = computed(() => {
    return value.value !== props.defaultValue;
});

const shouldNavigateAway = async () => {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
};

defineExpose({
    shouldNavigateAway,
});

</script>
