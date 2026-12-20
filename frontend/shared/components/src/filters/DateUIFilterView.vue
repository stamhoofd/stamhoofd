<template>
    <STList>
        <STListItem :selectable="true" element-name="label">
            <template #left>
                <Radio :model-value="filter.mode" :name="filter.id" :value="UIDateFilterMode.Equals" @update:model-value="filter.setMode($event)" @change="onChange" />
            </template>
            <p class="style-title-list">
                {{ $t('%bI') }}
            </p>

            <component :is="DateSelection" v-if="filter.mode === UIDateFilterMode.Equals" ref="input" v-model="filter.value" :required="!filter.builder.nullable" class="option" :placeholder="filter.builder.nullable ? $t('%Rs') : $t(`%bM`)" />
        </STListItem>

        <STListItem :selectable="true" element-name="label">
            <template #left>
                <Radio :model-value="filter.mode" :name="filter.id" :value="UIDateFilterMode.NotEquals" @update:model-value="filter.setMode($event)" @change="onChange" />
            </template>
            <p class="style-title-list">
                {{ $t('%bJ') }}
            </p>

            <component :is="DateSelection" v-if="filter.mode === UIDateFilterMode.NotEquals" ref="input" v-model="filter.value" :required="!filter.builder.nullable" class="option" :placeholder="filter.builder.nullable ? $t('%Rs') : $t(`%bM`)" />
        </STListItem>

        <STListItem :selectable="true" element-name="label">
            <template #left>
                <Radio :model-value="filter.mode" :name="filter.id" :value="UIDateFilterMode.GreaterThan" @update:model-value="filter.setMode($event)" @change="onChange" />
            </template>
            <p class="style-title-list">
                {{ $t('%bK') }}
            </p>

            <component :is="DateSelection" v-if="filter.mode === UIDateFilterMode.GreaterThan" ref="input" v-model="filter.value" class="option" :placeholder="$t(`%bM`)" />
        </STListItem>

        <STListItem :selectable="true" element-name="label">
            <template #left>
                <Radio :model-value="filter.mode" :name="filter.id" :value="UIDateFilterMode.LessThan" @update:model-value="filter.setMode($event)" @change="onChange" />
            </template>
            <p class="style-title-list">
                {{ $t('%bL') }}
            </p>

            <component :is="DateSelection" v-if="filter.mode === UIDateFilterMode.LessThan" ref="input" v-model="filter.value" class="option" :placeholder="$t(`%bM`)" />
        </STListItem>
    </STList>
</template>

<script lang="ts" setup>
import { nextTick, ref } from 'vue';
import DateSelection from '../inputs/DateSelection.vue';
import type { DateUIFilterEditor } from './DateUIFilterTypes';
import { UIDateFilterMode } from './DateUIFilterTypes';

defineProps<{
    filter: DateUIFilterEditor;
}>();

const input = ref<HTMLInputElement | null>(null);

async function onChange() {
    await nextTick();
    input.value?.focus?.();
}
</script>
