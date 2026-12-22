<template>
    <MultipleChoiceInput
        v-model="model"
        :items="eventTypes.map(type => ({ name: type.name, value: type.id }))"
        :nullable="nullable"
        :nullable-label="$t('%8o')"
    />
</template>

<script setup lang="ts" generic="T extends string[] | null">
import type { Ref } from 'vue';
import { useEventTypes } from '#hooks/useEventTypes.ts';
import MultipleChoiceInput from './MultipleChoiceInput.vue';

withDefaults(
    defineProps<{
        nullable?: boolean;
    }>(), {
        nullable: false,
    },
);

// Generic: only becomes null when nullable
const model = defineModel<T>({ required: true }) as Ref<string[] | null>;

const eventTypes = useEventTypes();
</script>
