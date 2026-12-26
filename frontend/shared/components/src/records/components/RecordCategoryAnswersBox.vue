<template>
    <template v-for="(section, index) of sections" :key="section.id">
        <template v-if="index > 0 || (section.id !== category.id && !hasTitle)">
            <STSeparator />
            <STTitle :level="2">
                {{ hasTitle ? section.title : section.name }}
            </STTitle>
        </template>

        <STDefinitionList :layout="section.layout">
            <template v-for="row of section.rows" :key="row.id">
                <STDefinitionListItem v-if="row.record === null" :label="row.label" :value="row.selected" :placeholder="$t('%1FW')" />
                <STDefinitionListItem v-else-if="row.answer instanceof RecordCheckboxAnswer" :label="row.label" :value="row.answer.selected ? $t('%wo') : $t('%18s')" :description="row.answer.comments" />
                <STDefinitionListItem v-else-if="row.file" :label="row.label">
                    <STButton variant="text" :icon="row.file.icon" :loading="downloadingFiles.has(row.file.id)" @click="download(row.file)">
                        {{ row.file.name ?? row.label }}
                    </STButton>
                </STDefinitionListItem>
                <STDefinitionListItem v-else :label="row.label" :value="!row.answer || row.answer.isEmpty ? null : row.answer.stringValue" :placeholder="$t('%1CJ')" :copyable="copyableTypes.includes(row.record.type)" />
            </template>
        </STDefinitionList>
    </template>
</template>

<script lang="ts" setup generic="T extends ObjectWithRecords">
import type { Decoder } from '@stamhoofd/common-encoding';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { ObjectWithRecords, RecordCategory } from '@stamhoofd/structures';
import { File, RecordCheckboxAnswer, RecordType } from '@stamhoofd/structures';
import { ref } from 'vue';
import { useAppContext } from '#context/appContext.ts';
import { useContext } from '#hooks/useContext.ts';
import { downloadFile } from '../../helpers/downloadFile.ts';
import { useRecordAnswerSections } from '../recordAnswerSections.ts';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

const props = withDefaults(
    defineProps<{
        value: T;
        category: RecordCategory;
        isAdmin?: boolean | null;
        /** The view shows the title of the first section above this box. Without it, the name of the category is never shown. */
        hasTitle?: boolean;
    }>(),
    {
        isAdmin: null,
    },
);

const app = useAppContext();
const context = useContext();
const owner = useRequestOwner();
const downloadingFiles = ref(new Set<string>());
const sections = useRecordAnswerSections(props);

/** What people paste elsewhere, such as in an email or on a map. */
const copyableTypes = [RecordType.Text, RecordType.Textarea, RecordType.Address, RecordType.Phone, RecordType.Email];

/**
 * A private file can only be read with a signed url, and that url expires - it is also cleared when the answer
 * is read from local storage. In that case we ask the server for a new one, which it only hands out for a file
 * that carries a valid signature.
 */
async function getDownloadUrl(file: File): Promise<string> {
    if (!file.isPrivate || file.signedUrl) {
        return file.getPublicPath();
    }

    const response = await context.value.optionalAuthenticatedServer.request({
        method: 'POST',
        path: '/file-signed-url',
        body: file,
        decoder: File as Decoder<File>,
        shouldRetry: false,
        owner,
    });

    return response.data.getPublicPath();
}

// A file of an answer is uploaded by a member, so we download it instead of sending anyone to its url
async function download(file: File) {
    if (downloadingFiles.value.has(file.id)) {
        return;
    }
    downloadingFiles.value.add(file.id);

    try {
        const url = await getDownloadUrl(file);

        try {
            await downloadFile(url, file.name ?? $t('%yU'));
        } catch (e) {
            // A webshop can run on any domain, which the file server doesn't always allow to fetch its files
            if (app === 'webshop') {
                window.open(url, '_blank', 'noopener');
                return;
            }
            throw e;
        }
    } catch (e) {
        Toast.fromError(e).show();
    } finally {
        downloadingFiles.value.delete(file.id);
    }
}

</script>
