<template>
    <div class="st-view document-view">
        <STNavigationBar :title="$t(`%1U`)">
            <template #right>
                <button v-if="hasPrevious || hasNext" type="button" class="button icon arrow-up" :disabled="!hasPrevious" v-tooltip="$t('%Ko')" @click="goBack" />
                <button v-if="hasNext || hasPrevious" type="button" class="button icon arrow-down" :disabled="!hasNext" v-tooltip="$t('%Kp')" @click="goForward" />
                <button v-long-press="(e: MouseEvent) => showContextMenu(e)" class="button icon more" type="button" @click.prevent="showContextMenu" @contextmenu.prevent="showContextMenu" />
            </template>
        </STNavigationBar>
        <main>
            <h1>
                {{ $t('%1U') }}
            </h1>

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

            <STList class="info">
                <STListItem>
                    <h3 class="style-definition-label">
                        {{ $t('%1Os') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ document.data.name }}
                    </p>
                </STListItem>

                <STListItem>
                    <h3 class="style-definition-label">
                        {{ $t('%6o') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ document.data.description }}
                    </p>
                </STListItem>

                <STListItem v-if="hasDocumentNumbers(template)">
                    <h3 class="style-definition-label">
                        {{ $t('%Kq') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ document.id }} ({{ document.number || 'Zonder nummer' }})
                    </p>
                </STListItem>
                <STListItem v-else>
                    <h3 class="style-definition-label">
                        {{ $t('Sleutel voor Belcotax') }}
                    </h3>
                    <p v-copyable class="style-definition-text style-copyable">
                        {{ getBelcotaxKey(template, document) }}
                    </p>
                </STListItem>

                <STListItem>
                    <h3 class="style-definition-label">
                        {{ $t('%1JJ') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ capitalizeFirstLetter(formatDateTime(document.createdAt)) }}
                    </p>
                </STListItem>

                <STListItem>
                    <h3 :class="'style-definition-label '+statusColor">
                        {{ $t('%1A') }}
                    </h3>
                    <p class="style-definition-text">
                        <span>{{ statusName }}</span>
                    </p>
                </STListItem>
            </STList>

            <ViewRecordCategoryAnswersBox v-for="category in recordCategories" :key="'category-'+category.id" :category="category" :value="document" />
        </main>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';

import type { TableActionSelection } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { useBackForward } from '@stamhoofd/components/hooks/useBackForward.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import ViewRecordCategoryAnswersBox from '@stamhoofd/components/records/components/ViewRecordCategoryAnswersBox.vue';
import type { Document, DocumentTemplatePrivate } from '@stamhoofd/structures';
import { DocumentStatusHelper, RecordCategory, RecordWarning } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { computed } from 'vue';
import { DocumentActionBuilder } from './DocumentActionBuilder';
import { getBelcotaxWarnings } from './getBelcotaxWarnings';
import { getBelcotaxKey, hasDocumentNumbers } from './hasDocumentNumbers';

const props = withDefaults(defineProps<{
    document: Document;
    template: DocumentTemplatePrivate;
    getNext?: ((document: Document) => Document) | null;
    getPrevious?: ((document: Document) => Document) | null;
    addDocument?: ((document: Document) => void) | null;
}>(), {
    getNext: null,
    getPrevious: null,
    addDocument: null,
});

const { hasNext, hasPrevious, goBack, goForward } = useBackForward('document', props);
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
    });
});

const statusName = computed(() => props.document ? DocumentStatusHelper.getName(props.document.status) : '');
const statusColor = computed(() => props.document ? DocumentStatusHelper.getColor(props.document.status) : '');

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
