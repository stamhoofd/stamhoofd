<template>
    <div class="container">
        <p v-if="filter.builder.description" class="style-description-block">
            {{ filter.builder.description }}
        </p>

        <p v-else-if="canPop" class="style-description-block">
            {{ $t("%AE") }}
        </p>

        <GroupUIFilterList v-if="filters.length" :filter="filter" @replace="copyFromChanged($event)" />

        <hr v-if="filters.length">

        <STList>
            <STListItem v-for="(builder, index) in builders" :key="index" :selectable="true" class="right-stack" @click="addFilter(builder)">
                <h3 class="style-title-list">
                    {{ capitalizeFirstLetter(builder.name) }}
                </h3>
                <p v-if="'description' in builder" class="style-description-small">
                    {{ builder.description }}
                </p>

                <template #left>
                    <span class="button icon gray" :class="builder.icon ?? 'filter'" />
                </template>
            </STListItem>
        </STList>
    </div>
</template>

<script lang="ts" setup>
import { ComponentWithProperties, useCanPop, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';

import { computed } from 'vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import { GroupUIFilter } from './GroupUIFilter';
import type { UIFilter, UIFilterBuilder } from './UIFilter';

import GroupUIFilterList from './components/GroupUIFilterList.vue';

const props = defineProps<{
    filter: GroupUIFilter;
}>();

const show = useShow();
const canPop = useCanPop();

const filters = computed(() => props.filter.filters);

const builders = computed(() => props.filter.builder.creatableBuilderGroups.flatMap(group => group.builders));

async function addFilter(builder: UIFilterBuilder) {
    const filter = builder.create();
    await show({
        components: [
            AsyncComponent(() => import('./UIFilterEditor.vue'), {
                filter,
                saveHandler: (f: UIFilter) => {
                    const ff = f.flatten();
                    if (!ff) {
                        return;
                    }
                    filters.value.push(ff);
                    copyFromChanged(props.filter.flatten());
                },
            }),
        ],
    });
}

function copyFromChanged(filter: UIFilter | null) {
    if (!filter) {
        props.filter.filters = [];
        return;
    }

    if (filter instanceof GroupUIFilter && filter.builder === props.filter.builder) {
        props.filter.filters = filter.filters;
        props.filter.mode = filter.mode;
        return;
    }

    filters.value.splice(0, filters.value.length, filter);
}
</script>
