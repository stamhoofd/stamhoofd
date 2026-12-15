<template>
    <SaveView :title="title" :loading="saving" @save="save">
        <h1>
            {{ title }}
        </h1>

        <p class="warning-box">
            {{ $t('%L5') }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox error-fields="description" :error-box="errors.errorBox" :title="$t(`%6o`)">
            <input v-model="description" class="input" type="text" :placeholder="$t(`%L6`)">
        </STInputBox>

        <div v-for="category of fieldCategories" :key="category.id" class="container">
            <hr>
            <h2>{{ category.name }}</h2>
            <p v-if="category.description" class="style-description pre-wrap" v-text="category.description" />

            <!-- todo: should records be filtered? -->
            <RecordAnswerInput v-for="record of category.records" :key="record.id" :record="record" :answers="answers" :validator="errors.validator" @patch="patchAnswers" />
        </div>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray } from '@stamhoofd/common-encoding';
import { useDismiss } from '@stamhoofd/browser-navigation';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import RecordAnswerInput from '@stamhoofd/components/inputs/RecordAnswerInput.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import type { DocumentTemplatePrivate, PatchAnswers } from '@stamhoofd/structures';
import { Document, DocumentData, RecordCategory } from '@stamhoofd/structures';
import type { ComputedRef } from 'vue';
import { computed, ref } from 'vue';

const props = defineProps<{
    isNew: boolean;
    document: Document;
    template: DocumentTemplatePrivate;
}>();

const requestOwner = useRequestOwner();
const context = useContext();
const { patch: patchDocument, patched: patchedDocument, hasChanges, addPatch } = usePatch(props.document);
const errors = useErrors();
const dismiss = useDismiss();
const saving = ref(false);

const fieldCategories = computed(() => {
    return RecordCategory.flattenCategories([...props.template.privateSettings.templateDefinition.documentFieldCategories, ...props.template.privateSettings.templateDefinition.groupFieldCategories], props.document);
}) as ComputedRef<RecordCategory[]>;

function markReviewed() {
    for (const answer of answers.value.values()) {
        const previousAnswer = props.document.data.fieldAnswers.get(answer.settings.id);
        if (!previousAnswer || previousAnswer.stringValue !== answer.stringValue) {
            answer.markReviewed();
        }
    }
}

const title = props.isNew ? $t('%a1M') : $t('%a4H');
const description = computed({
    get: () => patchedDocument.value.data.description,
    set: (value) => {
        addPatch({
            data: DocumentData.patch({
                description: value,
            }),
        });
    },
});
const answers = computed(() => patchedDocument.value.data.fieldAnswers);

function patchAnswers(patch: PatchAnswers) {
    addPatch({
        data: DocumentData.patch({
            fieldAnswers: patch,
        }),
    });
}

async function shouldNavigateAway() {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
}

async function validate() {
    // todo: validate information before continueing
}

async function save() {
    if (saving.value) {
        return;
    }

    saving.value = true;

    try {
        // Make sure answers are updated
        markReviewed();

        if (!await errors.validator.validate()) {
            saving.value = false;
            return;
        }

        await validate();

        const patch: PatchableArrayAutoEncoder<Document> = new PatchableArray() as PatchableArrayAutoEncoder<Document>;

        if (props.isNew) {
            patch.addPut(patchedDocument.value);
        } else {
            patchDocument.value.id = patchedDocument.value.id;
            patch.addPatch(patchDocument.value);
        }

        const response = await context.value.authenticatedServer.request({
            method: 'PATCH',
            path: '/organization/documents',
            body: patch,
            decoder: new ArrayDecoder(Document as Decoder<Document>),
            shouldRetry: false,
            owner: requestOwner,
        });
        const updatedDocument = response.data[0];

        if (updatedDocument) {
            patchDocument.value = Document.patch({});
            props.document.deepSet(updatedDocument);
        }

        dismiss({ force: true }).catch(reportCaughtException('browser.navigation.dismiss'));
    } catch (e) {
        reportBrowserException('browser.dashboard.edit_document_view', e);
        console.error(e);
        errors.errorBox = new ErrorBox(e);
    }

    saving.value = false;
}

defineExpose({
    shouldNavigateAway,
});
</script>
