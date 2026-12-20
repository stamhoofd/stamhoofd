<template>
    <STList>
        <STListItem :selectable="true" element-name="label">
            <template #left>
                <Radio v-model="filter.mode" :name="filter.id" :value="UIDateFilterMode.Equals" @change="onChange" />
            </template>
            <p class="style-title-list">
                {{ $t('%bI') }}
            </p>

            <component :is="DateSelection" v-if="filter.mode === UIDateFilterMode.Equals" ref="input" v-model="filter.value" :required="!filter.builder.nullable" class="option" :placeholder="filter.builder.nullable ? $t('%Rs') : $t(`%bM`)" />
        </STListItem>

        <STListItem :selectable="true" element-name="label">
            <template #left>
                <Radio v-model="filter.mode" :name="filter.id" :value="UIDateFilterMode.NotEquals" @change="onChange" />
            </template>
            <p class="style-title-list">
                {{ $t('%bJ') }}
            </p>

            <component :is="DateSelection" v-if="filter.mode === UIDateFilterMode.NotEquals" ref="input" v-model="filter.value" :required="!filter.builder.nullable" class="option" :placeholder="filter.builder.nullable ? $t('%Rs') : $t(`%bM`)" />
        </STListItem>

        <STListItem :selectable="true" element-name="label">
            <template #left>
                <Radio v-model="filter.mode" :name="filter.id" :value="UIDateFilterMode.GreaterThan" @change="onChange" />
            </template>
            <p class="style-title-list">
                {{ $t('%bK') }}
            </p>

            <component :is="DateSelection" v-if="filter.mode === UIDateFilterMode.GreaterThan" ref="input" v-model="filter.value" class="option" :placeholder="$t(`%bM`)" />
        </STListItem>

        <STListItem :selectable="true" element-name="label">
            <template #left>
                <Radio v-model="filter.mode" :name="filter.id" :value="UIDateFilterMode.LessThan" @change="onChange" />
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

const props = defineProps<{
    filter: DateUIFilterEditor;
}>();

const input = ref<HTMLInputElement | null>(null);

async function onChange() {
    // After and before need a date, also when the filter allows an empty date
    if (props.filter.value === null && (props.filter.mode === UIDateFilterMode.GreaterThan || props.filter.mode === UIDateFilterMode.LessThan)) {
        props.filter.value = new Date();
    }
    await nextTick();
    input.value?.focus?.();
}
</script>
