<template>
    <PreviewPanel v-model:wide="previewWide" class="judicial-record-preview-panel" :min-view-width="JUDICIAL_RECORD_MIN_VIEW_WIDTH">
        <div class="st-view judicial-record-review-view">
            <STNavigationBar :title="decided ? $t('Uittreksel') : $t('Beoordelen')">
                <template #right>
                    <button v-if="hasPrevious || hasNext" v-tooltip="$t('Vorige')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" data-testid="judicial-record-previous" @click="goBack" />
                    <button v-if="hasNext || hasPrevious" v-tooltip="$t('Volgende')" type="button" class="button icon arrow-down" :disabled="!hasNext" data-testid="judicial-record-next" @click="goForward" />
                </template>
            </STNavigationBar>

            <main>
                <h1>
                    {{ decided ? $t('Uittreksel van {member}', { member: memberName }) : $t('Uittreksel van {member} beoordelen', { member: memberName }) }}
                </h1>

                <p v-if="deliveredAt" class="style-description">
                    {{ $t('Aangeleverd op {date}.', { date: Formatter.dateTime(deliveredAt) }) }}
                </p>

                <STErrorsDefault :error-box="errors.errorBox" />

                <!-- Already decided: the document is gone, what is left is who decided what, and when -->
                <template v-if="decided">
                    <hr>
                    <h2>{{ $t('Beslissing') }}</h2>

                    <STList>
                        <STListItem class="left-center" data-testid="judicial-record-decision">
                            <template #left>
                                <IconContainer icon="file-qr-filled" :class="getOutcomeAppearance(decided.reviewDecision).color">
                                    <template #aside>
                                        <span :class="'icon small ' + getOutcomeAppearance(decided.reviewDecision).badge" />
                                    </template>
                                </IconContainer>
                            </template>

                            <h3 class="style-title-list">
                                {{ JudicialRecordHelper.getReviewDecisionName(decided.reviewDecision) }}
                            </h3>
                            <p v-if="decided.reviewDetails?.comment" class="style-description-small pre-wrap">
                                {{ $t('Opmerking: {comment}', { comment: decided.reviewDetails.comment }) }}
                            </p>
                            <p v-if="decided.reviewedAt" class="style-description-small">
                                {{ decided.reviewDetails?.name
                                    ? $t('Beoordeeld op {date} door {name}.', { date: Formatter.dateTime(decided.reviewedAt), name: decided.reviewDetails.name })
                                    : $t('Automatisch beoordeeld op {date}.', { date: Formatter.dateTime(decided.reviewedAt) }) }}
                            </p>
                        </STListItem>
                    </STList>
                </template>

                <template v-else-if="documentMissing">
                    <p class="error-box icon file">
                        {{ $t('Het document is niet meer beschikbaar, dus er is niets meer om te bekijken. Vraag het lid om een nieuw uittreksel aan te leveren.') }}
                    </p>
                </template>

                <template v-else-if="!loadFailed">
                    <hr>
                    <h2>{{ $t('Automatische controle') }}</h2>

                    <JudicialRecordCheckList :report="report" />

                    <!-- Without the room for a column, the document is read right here. -->
                    <div v-if="pdfData && !previewWide && !viewerFailed" class="container">
                        <hr>
                        <JudicialRecordPdfPreview :data="pdfData" :in-column="false" :file-menu-items="fileMenuItems" @error="onViewerError" />
                    </div>

                    <p v-if="viewerFailed" class="warning-box icon file">
                        {{ $t('We konden dit document niet weergeven. Download het om het te bekijken.') }}
                    </p>

                    <hr>
                    <h2>{{ $t('Beslissing') }}</h2>

                    <STList>
                        <STListItem v-for="outcome of judicialRecordReviewOutcomes" :key="outcome" :selectable="!saving" :disabled="saving" element-name="button" :data-testid="'judicial-record-outcome-' + outcome" @click="decide(outcome)">
                            <template #left>
                                <IconContainer icon="file-qr-filled" :class="getOutcomeAppearance(outcome).color">
                                    <template #aside>
                                        <span :class="'icon small ' + getOutcomeAppearance(outcome).badge" />
                                    </template>
                                </IconContainer>
                            </template>

                            <h3 class="style-title-list">
                                {{ JudicialRecordHelper.getReviewDecisionName(outcome) }}
                            </h3>
                            <p class="style-description-small">
                                {{ getOutcomeDescription(outcome) }}
                            </p>

                            <template #right>
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>
                    </STList>

                    <p class="style-description-small">
                        {{ $t('Het document wordt verwijderd zodra je een beslissing neemt. Enkel je beslissing en je opmerking blijven bewaard.') }}
                    </p>
                </template>
            </main>
        </div>

        <template v-if="pdfData && previewWide && !viewerFailed" #preview>
            <JudicialRecordPdfPreview :data="pdfData" :in-column="true" :file-menu-items="fileMenuItems" @error="onViewerError" />
        </template>
    </PreviewPanel>
</template>

<script setup lang="ts">
import { isSimpleError, isSimpleErrors, SimpleError } from '@stamhoofd/common-errors';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '../containers/AsyncComponent';
import { useBackForward } from '../hooks/useBackForward';
import { checkJudicialRecord } from '@stamhoofd/judicial-record-check';
import type { JudicialRecordCheckReport, JudicialRecordReviewView, PlatformMember } from '@stamhoofd/structures';
import { JUDICIAL_RECORD_MAX_COMMENT_LENGTH, JUDICIAL_RECORD_OUTCOMES_NEEDING_COMMENT, JudicialRecordHelper, JudicialRecordReviewDecision, judicialRecordReviewOutcomes } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import { useErrors } from '../errors/useErrors';
import IconContainer from '../icons/IconContainer.vue';
import PreviewPanel from '../layout/PreviewPanel.vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import { CenteredMessage } from '../overlays/CenteredMessage';
import { ContextMenuItem } from '../overlays/ContextMenu';
import JudicialRecordCheckList from '../members/components/judicial-record/JudicialRecordCheckList.vue';
import type { NavigationActions } from '../types/NavigationActions';
import { useNavigationActions } from '../types/NavigationActions';
import JudicialRecordPdfPreview from './JudicialRecordPdfPreview.vue';
import { JUDICIAL_RECORD_MAX_AGE_IN_DAYS, JUDICIAL_RECORD_MIN_VIEW_WIDTH } from './useJudicialRecordPdfSelection';
import { JUDICIAL_RECORD_MAX_AGE_AT_REVIEW_IN_DAYS, useJudicialRecordDocument, useJudicialRecordReviewView, useSubmitJudicialRecordReview } from './useJudicialRecordReview';

const props = withDefaults(defineProps<{
    member: PlatformMember;

    /** What to do once the decision is recorded. Defaults to the next extract of the list, or leaving the screen. */
    savedHandler?: ((navigate: NavigationActions) => Promise<void>) | null;

    /** Supplied by the list this member was opened from, so the arrows only appear when there is a list. */
    getPrevious?: ((current: PlatformMember) => PlatformMember | null) | null;
    getNext?: ((current: PlatformMember) => PlatformMember | null) | null;
}>(), {
    savedHandler: null,
    getPrevious: null,
    getNext: null,
});

const { hasNext, hasPrevious, goBack, goForward } = useBackForward('member', props);

const navigate = useNavigationActions();
const present = usePresent();
const errors = useErrors();
const fetchDocument = useJudicialRecordDocument();
const fetchReviewView = useJudicialRecordReviewView();
const submitReview = useSubmitJudicialRecordReview();

const memberName = props.member.patchedMember.firstName;

const saving = ref(false);

/** The document gets a column of its own when the window is wide enough, as in the delivery flow. */
const previewWide = ref(false);

const pdfData = ref<Uint8Array | null>(null);
const report = ref<JudicialRecordCheckReport | null>(null);
const deliveredAt = ref<Date | null>(null);
const documentMissing = ref(false);

/** Set when the extract was decided before: there is nothing left to decide, only to read back. */
const decided = ref<JudicialRecordReviewView | null>(null);
const viewerFailed = ref(false);

/** Set when the screen could not load what there is to judge, which is not the same as there being nothing. */
const loadFailed = ref(false);

/** The colour and badge of each outcome, so the three read apart before they are read at all. */
function getOutcomeAppearance(outcome: JudicialRecordReviewDecision): { color: string; badge: string } {
    switch (outcome) {
        case JudicialRecordReviewDecision.Ok:
            return { color: 'success', badge: 'success' };
        case JudicialRecordReviewDecision.TemporarilyRejected:
            return { color: 'secundary', badge: 'clock' };
        case JudicialRecordReviewDecision.PermanentlyRejected:
            return { color: 'error', badge: 'canceled' };
        case JudicialRecordReviewDecision.UnderReview:
            return { color: 'gray', badge: 'clock' };
    }
}

function getOutcomeDescription(outcome: JudicialRecordReviewDecision): string {
    switch (outcome) {
        case JudicialRecordReviewDecision.Ok:
            return $t('Dit lid mag werken met minderjarigen.');
        case JudicialRecordReviewDecision.TemporarilyRejected:
            return $t('Het lid moet een nieuw attest uploaden.');
        case JudicialRecordReviewDecision.PermanentlyRejected:
            return $t('Dit lid mag niet werken met minderjarigen.');
        case JudicialRecordReviewDecision.UnderReview:
            return '';
    }
}

/**
 * Only offered once the viewer could not draw the document, never on the normal path.
 *
 * The extract is deleted the moment a decision is recorded, which is what the member is promised; a menu that
 * invites every reviewer to keep a copy of every document they open would make that promise about our storage
 * rather than about the document. A reviewer who cannot see it at all still has to be able to do their job.
 */
const fileMenuItems = computed((): ContextMenuItem[] => {
    const file = documentFile.value;

    if (file === null || !viewerFailed.value) {
        return [];
    }

    return [
        ...(AppManager.shared.isNative ? [] : [new ContextMenuItem({ name: $t('Openen in nieuw tabblad'), icon: 'external', action: () => openInNewTab(file) })]),
        new ContextMenuItem({ name: $t('Downloaden'), icon: 'download', action: () => download(file) }),
    ];
});

const documentFile = computed((): File | null => {
    return pdfData.value === null ? null : new File([pdfData.value as BlobPart], 'uittreksel.pdf', { type: 'application/pdf' });
});

let objectUrl: string | null = null;

onBeforeUnmount(() => {
    if (objectUrl !== null) {
        URL.revokeObjectURL(objectUrl);
    }
});

function openInNewTab(file: File) {
    objectUrl ??= URL.createObjectURL(file);
    window.open(objectUrl, '_blank');
}

function download(file: File) {
    AppManager.shared.downloadFile(file, file.name).catch((error: unknown) => {
        errors.errorBox = new ErrorBox(error);
    });
}

onMounted(() => {
    load().catch(console.error);
});

/**
 * One request for what was decided before, one for the bytes, and then the checks on those bytes.
 *
 * The checks run here rather than being read back from the record: nothing stores them. They are cheap - a
 * couple of milliseconds for a document - but they are run one after the other and never with `Promise.all`,
 * which turns the short stalls of a handful of documents into one long block of the main thread.
 */
async function load() {
    try {
        await fetchAndCheck();
    } catch (error) {
        // Saving a decision deletes the extract, so a reviewer may not record one for a document they never
        // saw: until this screen is reopened there is nothing to decide with.
        loadFailed.value = true;
        errors.errorBox = new ErrorBox(error);
    }
}

async function fetchAndCheck() {
    const view = await fetchReviewView(props.member.id);

    deliveredAt.value = view.deliveredAt;

    if (view.reviewDecision !== JudicialRecordReviewDecision.UnderReview) {
        decided.value = view;
        return;
    }

    if (!view.hasDocument) {
        documentMissing.value = true;
        return;
    }

    let data: Uint8Array;

    try {
        data = await fetchDocument(props.member.id);
    } catch (error) {
        if ((isSimpleError(error) || isSimpleErrors(error)) && error.hasCode('judicial_record_document_removed')) {
            // Retention got there first: nothing left to judge, which the reviewer is told rather than shown
            documentMissing.value = true;
            return;
        }
        throw error;
    }

    pdfData.value = data;

    try {
        const outcome = await checkJudicialRecord({
            // pdf.js may transfer the buffer it is given to its worker, and the viewer still needs it
            data: data.slice(),
            firstName: props.member.patchedMember.details.firstName,
            lastName: props.member.patchedMember.details.lastName,
            birthDay: props.member.patchedMember.details.birthDay,
            maxAgeInDays: JUDICIAL_RECORD_MAX_AGE_IN_DAYS,

            // An extract that waited a fortnight for a reviewer was not out of date when the member delivered it,
            // but the day of delivery is not all there is to go on: by today it may not be older than this.
            review: { deliveredAt: view.deliveredAt, maxAgeInDays: JUDICIAL_RECORD_MAX_AGE_AT_REVIEW_IN_DAYS },
        });

        report.value = outcome.report;
    } catch (error) {
        // Not a verdict on the document: the reviewer reads it themselves, which is what they are here for
        console.error(error);
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'judicial_record_check_crashed',
            message: $t('We konden de automatische controle niet uitvoeren. Beoordeel het document zelf.'),
        }));
    }
}

function onViewerError(error: Error) {
    console.error(error);
    viewerFailed.value = true;
}

/** What the comment sheet asks for, for the outcome where the comment is the decision. */
function getCommentPrompt(): { description: string; placeholder: string; missing: string } {
    return {
        description: $t('Schrijf op wat er mis is. {member} en de beheerders die de status mogen zien, krijgen deze opmerking te zien.', { member: memberName }),
        placeholder: $t('Waarom dit uittreksel niet in orde is, en wat dit lid moet aanleveren'),
        missing: $t('Schrijf op waarom dit uittreksel niet in orde is, en wat dit lid moet aanleveren.'),
    };
}

/**
 * The decision is the click, not a separate save: the outcome that rests on a comment asks for it in a sheet
 * first, the two that carry none only confirm.
 */
async function decide(outcome: JudicialRecordReviewDecision) {
    if (saving.value || documentMissing.value || loadFailed.value || decided.value) {
        return;
    }

    if (!JUDICIAL_RECORD_OUTCOMES_NEEDING_COMMENT.includes(outcome)) {
        const name = JudicialRecordHelper.getReviewDecisionName(outcome);

        const confirmed = await CenteredMessage.confirm({
            title: $t('Uittreksel van {member} {outcome}?', { member: memberName, outcome: name.toLocaleLowerCase() }),
            confirmText: name,
            description: $t('Het document wordt meteen verwijderd.'),
            destructive: outcome === JudicialRecordReviewDecision.PermanentlyRejected,
        });

        if (!confirmed) {
            return;
        }

        await submit(outcome, null);
        return;
    }

    const prompt = getCommentPrompt();

    await present({
        components: [
            AsyncComponent(() => import('../overlays/InputSheet.vue'), {
                title: JudicialRecordHelper.getReviewDecisionName(outcome),
                description: prompt.description,
                saveText: JudicialRecordHelper.getReviewDecisionName(outcome),
                saveButtonClass: 'destructive',
                placeholder: prompt.placeholder,
                multiline: true,
                maxLength: JUDICIAL_RECORD_MAX_COMMENT_LENGTH,
                saveHandler: async (value: string) => {
                    if (!value.trim()) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            field: 'comment',
                            message: prompt.missing,
                        });
                    }

                    await submit(outcome, value.trim());
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    });
}

async function submit(outcome: JudicialRecordReviewDecision, comment: string | null) {
    saving.value = true;
    errors.errorBox = null;

    try {
        const blob = await submitReview(props.member.id, outcome, comment);

        props.member.family.insertFromBlob(blob);

        if (props.savedHandler) {
            await props.savedHandler(navigate);
            return;
        }

        // Opened from a list: on to the next extract, which is what the reviewer came to work through
        if (hasNext.value) {
            await goForward();
            return;
        }

        await navigate.dismiss({ force: true });
    } catch (error) {
        errors.errorBox = new ErrorBox(error);
        throw error;
    } finally {
        saving.value = false;
    }
}
</script>
