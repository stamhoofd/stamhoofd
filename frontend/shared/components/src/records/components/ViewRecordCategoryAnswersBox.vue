<template>
    <div class="container">
        <hr>
        <h2 class="style-with-button">
            <div>
                {{ sections[0]?.title ?? category.name }}
                <slot name="title-suffix" />
            </div>
            <div>
                <slot name="buttons" />
            </div>
        </h2>

        <RecordCategoryAnswersBox :value="value as ObjectWithRecords" :category="category" :is-admin="isAdmin" has-title />
    </div>
</template>

<script lang="ts" setup generic="T extends ObjectWithRecords">
import type { ObjectWithRecords, RecordCategory } from '@stamhoofd/structures';
import { useRecordAnswerSections } from '../recordAnswerSections.ts';
import RecordCategoryAnswersBox from './RecordCategoryAnswersBox.vue';

const props = withDefaults(
    defineProps<{
        value: T;
        category: RecordCategory;
        isAdmin?: boolean | null;
    }>(),
    {
        isAdmin: null,
    },
);

// The title above the box is that of the first section, which is a subcategory when the category has no answers of its own
const sections = useRecordAnswerSections(props);
</script>
