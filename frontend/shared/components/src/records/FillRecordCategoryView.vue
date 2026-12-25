<template>
    <SaveView :loading="loading" :save-text="saveText" :prefer-large-button="preferLargeButton" :data-submit-last-field="submitLastField ? '' : undefined" @save="save">
        <FillRecordCategoryBox :category="category" :value="patchedValue" :validator="errors.validator" :force-mark-reviewed="forceMarkReviewed" @patch="addPatch" />
    </SaveView>
</template>

<script setup lang="ts" generic="T extends ObjectWithRecords">
import { PatchMap, patchObject } from '@stamhoofd/common-encoding';
import type { ObjectWithRecords, PatchAnswers, RecordCategory } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed, ref } from 'vue';

import { ErrorBox } from '../errors/ErrorBox';
import { useErrors } from '../errors/useErrors';
import { CenteredMessage } from '../overlays/CenteredMessage';
import type { NavigationActions } from '../types/NavigationActions';
import { useNavigationActions } from '../types/NavigationActions';
import FillRecordCategoryBox from './components/FillRecordCategoryBox.vue';

const props = withDefaults(
    defineProps<{
        category: RecordCategory;
        value: T;
        saveHandler: (patch: PatchAnswers, navigate: NavigationActions) => Promise<void> | void;
        saveText?: string;
        forceMarkReviewed?: boolean | null;
        /**
         * Answers in a preview are thrown away, so closing never asks for confirmation
         */
        isPreview?: boolean;
        preferLargeButton?: boolean;
        /**
         * Enter in the last field saves, instead of only closing the keyboard on a phone
         */
        submitLastField?: boolean;
    }>(), {
        saveText: () => $t('%1Op'),
        forceMarkReviewed: null,
        isPreview: false,
        preferLargeButton: false,
        submitLastField: false,
    },
);

const patch = ref(new PatchMap()) as Ref<PatchAnswers>;
const patchedValue = computed(() => {
    const patched = props.value.patchRecordAnswers(patch.value);
    return patched;
});

function addPatch(p: PatchAnswers) {
    patch.value = patchObject(patch.value, p);
}

const loading = ref(false);
const errors = useErrors();
const navigate = useNavigationActions();

async function save() {
    if (loading.value) {
        return;
    }

    loading.value = true;

    try {
        if (!await errors.validator.validate()) {
            loading.value = false;
            return;
        }

        await props.saveHandler(patch.value, navigate);
        patch.value = new PatchMap() as PatchAnswers;
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    loading.value = false;
}

const hasChanges = computed(() => {
    return patch.value.size > 0;
});

async function shouldNavigateAway() {
    if (props.isPreview || (!hasChanges.value && !loading.value)) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
}

defineExpose({
    shouldNavigateAway,
});

</script>
