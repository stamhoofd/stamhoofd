<template>
    <PreviewPanel v-model:wide="previewWide" class="judicial-record-preview-panel" :min-view-width="JUDICIAL_RECORD_MIN_VIEW_WIDTH">
        <div class="st-view judicial-record-review-view">
            <STNavigationBar :title="decided ? $t('%aEX') : $t('%aBA')">
                <template #right>
                    <button v-if="showBackForward" v-tooltip="$t('%1O5')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" data-testid="judicial-record-previous" @click="goBack" />
                    <button v-if="showBackForward" v-tooltip="$t('%19q')" type="button" class="button icon arrow-down" :disabled="!hasNext" data-testid="judicial-record-next" @click="goForward" />
                </template>
            </STNavigationBar>

            <main>
                <h1>
                    {{ decided ? $t('%aAQ', { member: memberName }) : $t('Uittreksel van {member} beoordelen', { member: memberName }) }}
                </h1>

                <p v-if="deliveredAt" class="style-description">
                    {{ $t('%aEW', { date: Formatter.dateTime(deliveredAt) }) }}
                </p>

                <STList>
                    <STListItem :selectable="true" element-name="button" class="left-center" data-testid="judicial-record-member" @click="showMember">
                        <template #left>
                            <!-- Members have no profile picture yet -->
                            <STThumbnail size="large" :initials="member.patchedMember.details.getShortCode(2)" :color="ColorHelper.getColorForId(member.id)" icon="user" />
                        </template>

                        <h3 class="style-title-list">
                            {{ member.patchedMember.name }}
                        </h3>
                        <p v-if="member.patchedMember.details.birthDay" class="style-description-small">
                            {{ $t('Geboren op {date}', { date: Formatter.date(member.patchedMember.details.birthDay, true) }) }}
                        </p>

                        <template #right>
                            <STIcon name="arrow-right-small" />
                        </template>
                    </STListItem>
                </STList>

                <STErrorsDefault :error-box="errors.errorBox" />

                <!-- Already decided: the document is gone, what is left is who decided what, and when -->
                <template v-if="decided">
                    <hr>
                    <h2>{{ $t('%al') }}</h2>

                    <STList>
                        <STListItem class="left-center" data-testid="judicial-record-decision">
                            <template #left>
                                <STThumbnail size="large" icon="file-qr-filled" :variant="getOutcomeAppearance(decided.reviewDecision).color" :badge="getOutcomeAppearance(decided.reviewDecision).badge" :badge-variant="getOutcomeAppearance(decided.reviewDecision).color" badge-size="medium" />
                            </template>

                            <h3 class="style-title-list">
                                {{ JudicialRecordHelper.getReviewDecisionName(decided.reviewDecision) }}
                            </h3>
                            <p v-if="decided.reviewDetails?.comment" class="style-description-small pre-wrap">
                                {{ $t('%aC0', { comment: decided.reviewDetails.comment }) }}
                            </p>
                            <p v-if="decided.reviewedAt" class="style-description-small">
                                {{ decided.reviewDetails?.name
                                    ? $t('%aBa', { date: Formatter.dateTime(decided.reviewedAt), name: decided.reviewDetails.name })
                                    : $t('%aBZ', { date: Formatter.dateTime(decided.reviewedAt) }) }}
                            </p>
                        </STListItem>
                    </STList>
                </template>

                <template v-else-if="documentMissing">
                    <p class="error-box icon file">
                        {{ $t('%aBI') }}
                    </p>
                </template>

                <template v-else-if="isLocked">
                    <hr>
                    <SecurityKeyUnlockPrompt />
                </template>

                <template v-else-if="!loadFailed">
                    <template v-if="!checkCrashed">
                        <hr>
                        <h2>{{ $t('%aCC') }}</h2>

                        <JudicialRecordCheckList :report="report" />
                    </template>

                    <!-- Without the room for a column, the document is read right here. -->
                    <div v-if="pdfData && !previewWide && !viewerFailed" class="container">
                        <hr>
                        <JudicialRecordPdfPreview :data="pdfData" :in-column="false" :file-menu-items="[]" @error="onViewerError" />
                    </div>

                    <STMessageBox v-if="documentFile && viewerFailed" variant="warning" data-testid="judicial-record-viewer-failed">
                        {{ $t('%aBq') }}
                        <template #button>
                            <STButton variant="outline" size="small" data-testid="judicial-record-download" @click="download(documentFile)">
                                {{ $t('%1B7') }}
                            </STButton>
                        </template>
                    </STMessageBox>
                </template>

                <!-- A decision deletes the extract, so there is none to take before the document is there -->
                <template v-if="canDecide">
                    <hr>
                    <h2>{{ $t('%al') }}</h2>

                    <STList>
                        <STListItem v-for="outcome of judicialRecordReviewOutcomes" :key="outcome" :selectable="!saving" :disabled="saving" element-name="button" :data-testid="'judicial-record-outcome-' + outcome" @click="decide(outcome)">
                            <template #left>
                                <STThumbnail size="large" icon="file-qr-filled" :variant="getOutcomeAppearance(outcome).color" :badge="getOutcomeAppearance(outcome).badge" :badge-variant="getOutcomeAppearance(outcome).color" badge-size="medium" />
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
                </template>

                <template v-if="hasNext && !showBackForward">
                    <hr>
                    <STButton icon="arrow-down" data-testid="judicial-record-skip" @click="goForward">
                        {{ $t('Volgende uittreksel') }}
                    </STButton>
                </template>
            </main>
        </div>

        <template v-if="pdfData && previewWide && !viewerFailed" #preview>
            <JudicialRecordPdfPreview :data="pdfData" :in-column="true" :file-menu-items="[]" @error="onViewerError" />
        </template>
    </PreviewPanel>
</template>

<script setup lang="ts">
import { reportCaughtException } from '#errors/reportCaughtException';
import { isSimpleError, isSimpleErrors, SimpleError } from '@stamhoofd/common-errors';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { ColorHelper } from '../ColorHelper';
import { useMemberViewLoaders } from '../members/memberViewLoaders';
import { AsyncComponent } from '../containers/AsyncComponent';
import { useBackForward } from '../hooks/useBackForward';
import { checkJudicialRecord } from '@stamhoofd/judicial-record-check';
import { useDecryptedItem } from '@stamhoofd/frontend-security-keys/useDecryptedItem.ts';
import { useSecurityKeyUnlock } from '@stamhoofd/frontend-security-keys/useSecurityKeyUnlock.ts';
import type { EncryptedItemKeys, JudicialRecordCheckReport, JudicialRecordReviewView, PlatformMember } from '@stamhoofd/structures';
import { JUDICIAL_RECORD_MAX_COMMENT_LENGTH, JUDICIAL_RECORD_OUTCOMES_NEEDING_COMMENT, JudicialRecordHelper, JudicialRecordReviewAction, JudicialRecordReviewDecision, judicialRecordReviewOutcomes } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import { useErrors } from '../errors/useErrors';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import PreviewPanel from '../layout/PreviewPanel.vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import SecurityKeyUnlockPrompt from '../security-keys/SecurityKeyUnlockPrompt.vue';
import { CenteredMessage } from '../overlays/CenteredMessage';
import JudicialRecordCheckList from '../members/components/judicial-record/JudicialRecordCheckList.vue';
import type { NavigationActions } from '../types/NavigationActions';
import { useNavigationActions } from '../types/NavigationActions';
import JudicialRecordPdfPreview from './JudicialRecordPdfPreview.vue';
import { JUDICIAL_RECORD_MAX_AGE_IN_DAYS, JUDICIAL_RECORD_MIN_VIEW_WIDTH } from './judicialRecordLimits';
import type { JudicialRecordReviewSession } from './JudicialRecordReviewSession';
import { JUDICIAL_RECORD_MAX_AGE_AT_REVIEW_IN_DAYS, useJudicialRecordDocument, useJudicialRecordReviewView, useSubmitJudicialRecordReview } from './useJudicialRecordReview';
import { useWaitingJudicialRecords } from './useWaitingJudicialRecords';

const props = withDefaults(defineProps<{
    member: PlatformMember;

    /** What to do once the decision is recorded. Defaults to the next extract of the list, or leaving the screen. */
    savedHandler?: ((navigate: NavigationActions) => Promise<void>) | null;

    /** Supplied by the list this member was opened from, so the arrows only appear when there is a list. */
    getPrevious?: ((current: PlatformMember) => PlatformMember | null) | null;
    getNext?: ((current: PlatformMember) => PlatformMember | null) | null;

    /** Supplied by the list, to know when the reviewer comes back to it and whether it is still up to date then. */
    session?: JudicialRecordReviewSession | null;
}>(), {
    savedHandler: null,
    session: null,
    getPrevious: null,
    getNext: null,
});

const { hasNext, hasPrevious, goBack, goForward, showBackForward } = useBackForward('member', props);

const navigate = useNavigationActions();
const present = usePresent();
const errors = useErrors();
const fetchDocument = useJudicialRecordDocument();
const fetchReviewView = useJudicialRecordReviewView();
const submitReview = useSubmitJudicialRecordReview();
const { reloadWaitingCount } = useWaitingJudicialRecords();
const memberViewLoaders = useMemberViewLoaders();

const memberName = props.member.patchedMember.firstName;

const saving = ref(false);

/** The document gets a column of its own when the window is wide enough, as in the delivery flow. */
const previewWide = ref(false);

const pdfData = ref<Uint8Array | null>(null);

/** The document as it is stored. Null for one that was delivered before documents were encrypted. */
const encryptedDocument = shallowRef<{ item: EncryptedItemKeys; ciphertext: Uint8Array<ArrayBuffer> } | null>(null);
const { data: decryptedDocument, error: decryptError } = useDecryptedItem(encryptedDocument);
const { privateKey, lock } = useSecurityKeyUnlock();
const isLocked = computed(() => encryptedDocument.value !== null && privateKey.value === null);

const report = ref<JudicialRecordCheckReport | null>(null);
const deliveredAt = ref<Date | null>(null);
const recordId = ref<string | null>(null);
const documentMissing = ref(false);

/** Set when the extract was decided before: there is nothing left to decide, only to read back. */
const decided = ref<JudicialRecordReviewView | null>(null);
const viewerFailed = ref(false);

/** Set when the screen could not load what there is to judge, which is not the same as there being nothing. */
const loadFailed = ref(false);

const checkCrashed = ref(false);

const canDecide = computed(() => pdfData.value !== null && !isLocked.value && !decided.value && !documentMissing.value && !loadFailed.value);

/** The colour and badge of each outcome, so they read apart before they are read at all. */
function getOutcomeAppearance(outcome: JudicialRecordReviewAction): { color: 'success' | 'secondary' | 'error' | 'gray'; badge: string } {
    switch (outcome) {
        case JudicialRecordReviewDecision.Ok:
            return { color: 'success', badge: 'success' };
        case JudicialRecordReviewDecision.TemporarilyRejected:
            return { color: 'secondary', badge: 'error' };
        case JudicialRecordReviewAction.NotAdmitted:
            return { color: 'error', badge: 'declined' };
        case JudicialRecordReviewDecision.UnderReview:
            return { color: 'gray', badge: 'clock' };
    }
}

function getOutcomeDescription(outcome: JudicialRecordReviewAction): string {
    switch (outcome) {
        case JudicialRecordReviewDecision.Ok:
            return $t('{member} mag werken met minderjarigen.', { member: memberName });
        case JudicialRecordReviewDecision.TemporarilyRejected:
            return $t('Geef opmerkingen en vraag het lid een nieuw uittreksel te uploaden.');
        case JudicialRecordReviewAction.NotAdmitted:
            return $t('Contacteer {member} en de betrokkenen om afspraken te maken.', { member: memberName });
        case JudicialRecordReviewDecision.UnderReview:
            return '';
    }
}

/**
 * Only offered for download once the viewer could not draw it, never on the normal path.
 *
 * The extract is deleted the moment a decision is recorded, which is what the member is promised; a menu that
 * invites every reviewer to keep a copy of every document they open would make that promise about our storage
 * rather than about the document. A reviewer who cannot see it at all still has to be able to do their job.
 */
const documentFile = computed((): File | null => {
    return pdfData.value === null ? null : new File([pdfData.value as BlobPart], 'uittreksel.pdf', { type: 'application/pdf' });
});

function download(file: File) {
    AppManager.shared.downloadFile(file, file.name).catch((error: unknown) => {
        errors.errorBox = new ErrorBox(error);
    });
}

onMounted(() => {
    props.session?.open();
    load().catch(reportCaughtException('browser.components.judicial_record_review_view'));
});

onBeforeUnmount(() => {
    props.session?.close();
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
    recordId.value = view.recordId;

    if (view.reviewDecision !== JudicialRecordReviewDecision.UnderReview) {
        decided.value = view;
        return;
    }

    if (!view.hasDocument) {
        documentMissing.value = true;
        return;
    }

    let data: Uint8Array<ArrayBuffer>;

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

    if (view.encryption) {
        encryptedDocument.value = { item: view.encryption, ciphertext: data };
        return;
    }

    await openDocument(data);
}

watch(decryptedDocument, (data) => {
    if (!data) {
        // The key was locked: what it opened may not stay on the screen
        pdfData.value = null;
        report.value = null;
        checkCrashed.value = false;
        return;
    }
    // Any other error is about something else, such as a decision that came too late for this extract
    if (errors.errorBox?.hasCode('security_key_cannot_open_item')) {
        errors.errorBox = null;
    }
    openDocument(data).catch(reportCaughtException('browser.components.judicial_record_review_view'));
});

watch(decryptError, (error) => {
    if (!error) {
        return;
    }
    errors.errorBox = new ErrorBox(error);

    if ((isSimpleError(error) || isSimpleErrors(error)) && error.hasCode('security_key_cannot_open_item')) {
        // Another key may open it, so ask for one again
        lock();
        return;
    }
    loadFailed.value = true;
});

async function openDocument(data: Uint8Array<ArrayBuffer>) {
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
            review: { deliveredAt: deliveredAt.value!, maxAgeInDays: JUDICIAL_RECORD_MAX_AGE_AT_REVIEW_IN_DAYS },
        });

        if (pdfData.value !== data) {
            // Locked in the meantime
            return;
        }
        report.value = outcome.report;
    } catch (error) {
        // Not a verdict on the document: the reviewer reads it themselves, which is what they are here for
        console.error(error);
        checkCrashed.value = true;
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'judicial_record_check_crashed',
            message: $t('%aCx'),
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
        description: $t('Schrijf op wat er mis is. {member} krijgt meteen een e-mail met deze opmerking. Ook beheerders die de status mogen zien, kunnen ze lezen.', { member: memberName }),
        placeholder: $t('%aE2'),
        missing: $t('%aAm'),
    };
}

async function decide(outcome: JudicialRecordReviewAction) {
    if (saving.value || !canDecide.value) {
        return;
    }

    // The screen can load a newer extract while a sheet or popup is open, and that one has not been read yet
    const reviewedId = recordId.value;

    if (outcome === JudicialRecordReviewAction.NotAdmitted) {
        await present({
            components: [
                AsyncComponent(() => import('./JudicialRecordNotAdmittedView.vue'), {
                    member: props.member,
                    removeHandler: () => sendReview(outcome, null, reviewedId),
                    removedHandler: continueAfterDecision,
                }),
            ],
            modalDisplayStyle: 'popup',
        });
        return;
    }

    if (!JUDICIAL_RECORD_OUTCOMES_NEEDING_COMMENT.includes(outcome)) {
        const confirmed = await CenteredMessage.confirm({
            title: $t('Uittreksel van {member} goedkeuren?', { member: memberName }),
            confirmText: $t('Goedkeuren'),
            description: $t('%aCH'),
            destructive: false,
        });

        if (!confirmed) {
            return;
        }

        try {
            await submit(outcome, null, reviewedId);
        } catch {
            // Shown in the view by submit, which only throws for the sheet with the comment
        }
        return;
    }

    const prompt = getCommentPrompt();

    await present({
        components: [
            AsyncComponent(() => import('../overlays/InputSheet.vue'), {
                title: JudicialRecordHelper.getReviewDecisionName(outcome),
                description: prompt.description,
                action: { type: 'destructive', text: JudicialRecordHelper.getReviewDecisionName(outcome) },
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

                    await submit(outcome, value.trim(), reviewedId);
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    });
}

async function sendReview(outcome: JudicialRecordReviewAction, comment: string | null, reviewedId: string | null) {
    try {
        const blob = await submitReview(props.member.id, outcome, comment, reviewedId);
        props.member.family.insertFromBlob(blob);
    } catch (error) {
        if ((isSimpleError(error) || isSimpleErrors(error)) && (error.hasCode('judicial_record_already_reviewed') || error.hasCode('judicial_record_not_found'))) {
            // Another reviewer was faster: show what they decided, or the extract that was delivered since
            props.session?.changed();
            pdfData.value = null;
            encryptedDocument.value = null;
            report.value = null;
            viewerFailed.value = false;
            checkCrashed.value = false;
            await load();
        }
        throw error;
    } finally {
        // Not awaited: the reviewer goes on to the next extract
        void reloadWaitingCount();
    }
    props.session?.changed();
}

async function submit(outcome: JudicialRecordReviewAction, comment: string | null, reviewedId: string | null) {
    saving.value = true;
    errors.errorBox = null;

    try {
        await sendReview(outcome, comment, reviewedId);
        await continueAfterDecision();
    } catch (error) {
        errors.errorBox = new ErrorBox(error);
        throw error;
    } finally {
        saving.value = false;
    }
}

/** Opens the member on top of the review, so the reviewer comes back to the extract when they close it. */
async function showMember() {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(memberViewLoaders.member, { member: props.member }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function continueAfterDecision() {
    Toast.success($t('De beoordeling van {member} is opgeslagen.', { member: memberName })).show();

    if (props.savedHandler) {
        await props.savedHandler(navigate);
        return;
    }

    // Opened from a list: on to the next extract, which is what the reviewer came to work through
    if (hasNext.value) {
        await goForward();
        return;
    }

    await navigate.pop({ force: true });
}
</script>
