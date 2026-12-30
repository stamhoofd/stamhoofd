<template>
    <div class="st-view document-view">
        <STNavigationBar :title="$t(`%1U`)">
            <template #right>
                <button v-if="showBackForward" v-tooltip="$t('%Ko')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" @click="goBack" />
                <button v-if="showBackForward" v-tooltip="$t('%Kp')" type="button" class="button icon arrow-down" :disabled="!hasNext" @click="goForward" />
                <button v-long-press="(e: MouseEvent) => showContextMenu(e)" class="button icon more" type="button" @click.prevent="showContextMenu" @contextmenu.prevent="showContextMenu" />
            </template>
        </STNavigationBar>
        <main>
            <STTitle>
                {{ document.data.name || $t('%1U') }}
                <template #suffix>
                    <STTag :label="DocumentStatusHelper.getName(document.status)" :icon="statusVisual.icon" :variant="statusVisual.variant" />
                </template>
            </STTitle>

            <BelcotaxStatusBox :template="template" :document="document" />

            <p v-if="unlinkedAnswers.length" class="info-box">
                {{ $t('%5T', { unlinkedAnswersText }) }}
                <button class="button text" type="button" @click="resetDocument">
                    {{ $t('%x') }}
                </button>
            </p>

            <div v-if="hasWarnings" class="hover-box container">
                <ul class="member-records">
                    <li v-for="warning in sortedWarnings" :key="warning.id" :class="{ [warning.type]: true }">
                        <span :class="'icon '+warning.icon" />
                        <span class="text">{{ warning.text }}</span>
                    </li>
                </ul>
                <hr>
            </div>

            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem icon="clock" :label="$t('%1JJ')" :value="formatDateTime(document.createdAt)" />
                <STDefinitionListItem v-if="hasDocumentNumbers(template)" icon="file" :label="$t('%Kq')" :value="document.number?.toString()" :placeholder="$t('%aLs')" copyable />
                <STDefinitionListItem v-else icon="file" :label="$t('Sleutel voor Belcotax')" :value="getBelcotaxKey(template, document)" copyable />
                <STDefinitionListItem icon="feedback-line" :label="$t('%6o')" :value="document.data.description" />
            </STDefinitionList>

            <ViewRecordCategoryAnswersBox v-for="category in recordCategories" :key="'category-'+category.id" :category="category" :value="document" />

            <STSeparator />
            <STTitle :level="2">
                {{ $t('%aHy') }}
            </STTitle>
            <STDefinitionList>
                <STDefinitionListItem :label="$t('%d')" :value="document.id" copyable />
            </STDefinitionList>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';

import type { TableActionSelection } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { useBackForward } from '@stamhoofd/components/hooks/useBackForward.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import ViewRecordCategoryAnswersBox from '@stamhoofd/components/records/components/ViewRecordCategoryAnswersBox.vue';
import type { Document, DocumentTemplatePrivate } from '@stamhoofd/structures';
import { DocumentStatusHelper, RecordCategory, RecordWarning } from '@stamhoofd/structures';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';

import { computed } from 'vue';
import BelcotaxStatusBox from './BelcotaxStatusBox.vue';
import { DocumentActionBuilder } from './DocumentActionBuilder';
import { documentStatusVisuals } from './documentListRow';
import { getBelcotaxWarnings } from './getBelcotaxWarnings';
import { getBelcotaxKey, hasDocumentNumbers } from './hasDocumentNumbers';

const props = withDefaults(defineProps<{
    document: Document;
    template: DocumentTemplatePrivate;
    getNext?: ((document: Document) => Document) | null;
    getPrevious?: ((document: Document) => Document) | null;
    addDocument?: ((document: Document) => void) | null;
    onDocumentsDeleted?: ((documents: Document[], existing: Document[]) => void) | null;
}>(), {
    getNext: null,
    getPrevious: null,
    addDocument: null,
    onDocumentsDeleted: null,
});

const { hasNext, hasPrevious, goBack, goForward, showBackForward } = useBackForward('document', props);
const context = useContext();
const navigationActions = useNavigationActions();
const { present } = navigationActions;

const usedAnswers = computed(() => {
    return [...props.document.getRecordAnswers().values()].filter((a) => {
        return !!recordCategories.value.find((c) => {
            return !!c.getAllRecords().find((r) => {
                return r.id === a.settings.id;
            });
        });
    });
});

const warnings = computed(() => {
    const warnings: RecordWarning[] = [];

    for (const answer of usedAnswers.value) {
        warnings.push(...answer.getWarnings());
    }
    warnings.push(...getBelcotaxWarnings(props.template, props.document));

    return warnings;
});

const sortedWarnings = computed(() => warnings.value.slice().sort(RecordWarning.sort));

const hasWarnings = computed(() => warnings.value.length > 0);

const unlinkedAnswers = computed(() => usedAnswers.value.filter(a => !!a.reviewedAt));
const unlinkedAnswersText = computed(() => Formatter.joinLast(unlinkedAnswers.value.map(a => a.settings.name.toString()), ', ', ' en '));

const actionBuilder = computed(() => {
    return new DocumentActionBuilder({
        $context: context.value,
        template: props.template,
        navigationActions,
        addDocument: props.addDocument ?? undefined,
        onDocumentsDeleted: props.onDocumentsDeleted ?? undefined,
    });
});

const statusVisual = computed(() => documentStatusVisuals[props.document.status]);

function showContextMenu(event: MouseEvent) {
    const el = event.currentTarget as HTMLElement;
    const bounds = el.getBoundingClientRect();

    const displayedComponent = AsyncComponent(() => import('@stamhoofd/components/tables/TableActionsContextMenu.vue'), {
        x: bounds.left,
        y: bounds.bottom,
        xPlacement: 'right',
        yPlacement: 'bottom',
        actions: actionBuilder.value.getActions(),
        // selection: todo
        selection: {
            filter: {}, // todo
            fetcher: {}, // todo
            markedRows: new Map([[props.document.id, props.document]]),
            markedRowsAreSelected: true,
        } as TableActionSelection<Document>,
    });
    present(displayedComponent.setDisplayStyle('overlay')).catch(reportCaughtException('browser.navigation.present'));
}

function resetDocument() {
    actionBuilder.value.resetDocuments([props.document]).catch(reportCaughtException('browser.dashboard.document_view'));
}

const recordCategories = computed(() => {
    return RecordCategory.flattenCategories(
        [...props.template.privateSettings.templateDefinition.documentFieldCategories, ...props.template.privateSettings.templateDefinition.groupFieldCategories],
        props.document,
    );
});
</script>
