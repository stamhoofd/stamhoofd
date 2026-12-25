<template>
    <div class="st-view">
        <ViewNavigationBar :title="title" :actions="actions" has-toolbar />

        <main>
            <STTitle>
                {{ title }}
            </STTitle>
            <p>{{ type.description }}</p>

            <STErrorsDefault :error-box="errors.errorBox" />

            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem icon="flag" :label="$t('%1A')" :value="statusName(notification.status)">
                    <template #suffix>
                        <STIcon :name="statusVisual.icon" size="small" :variant="statusVisual.variant" />
                    </template>
                    <template v-if="isReviewer && !canReview" #actions>
                        <STButton variant="outline" size="small" data-testid="change-status" @click="chooseStatus">
                            {{ $t('%1Ki') }}
                        </STButton>
                    </template>
                </STDefinitionListItem>
                <STDefinitionListItem icon="calendar" :label="$t('%ag')" :value="capitalizeFirstLetter(formatDateRange(notification.startDate, notification.endDate, undefined, false))" />
                <STDefinitionListItem v-for="event of notification.events" :key="event.id" icon="event" :label="$t('%B9')" :value="event.name" :selectable="isReviewer" @click="openEvent(event)" />
                <STDefinitionListItem v-if="notification.events.length === 0" icon="event" :label="$t('%uB')" :placeholder="$t('%1FW')" />
                <STDefinitionListItem v-if="app === 'admin'" icon="company" :label="$t('%cL')" :value="notification.organization.name" :description="notification.organization.uri" />
                <STDefinitionListItem v-if="notification.submittedBy && notification.submittedAt" icon="user" :label="$t('%wC')" :value="notification.submittedBy.name" :description="formatDate(notification.submittedAt, true)" />
                <STDefinitionListItem v-if="notification.feedbackText && notification.status !== EventNotificationStatus.Accepted" icon="feedback-line" :label="$t('%YT')" :value="notification.feedbackText">
                    <template v-if="isReviewer" #actions>
                        <STButton variant="icon" size="small" icon="edit" :label="$t('%1Ki')" @click="editFeedbackText" />
                    </template>
                </STDefinitionListItem>
                <STDefinitionListItem v-if="isReviewer && notification.status !== EventNotificationStatus.Accepted && notification.acceptedRecordAnswers.size > 0 && diffList.length" icon="history" :label="$t('%Ca')">
                    <PatchListText :items="diffList" />
                    <template #actions>
                        <STButton v-tooltip="$t('%ah')" variant="icon" size="small" icon="eye" :label="$t('%ah')" @click="showOriginalAnswers" />
                    </template>
                </STDefinitionListItem>
            </STDefinitionList>

            <template v-if="notification.status === EventNotificationStatus.Draft">
                <hr>
                <h2>{{ $t('%zM') }}</h2>
                <p>{{ $t('%ai') }}</p>

                <STList>
                    <STListItem v-for="category of recordCategories" :key="category.id" :selectable="isEnabled(category)" :disabled="!isEnabled(category)" @click="editRecordCategory(category)">
                        <template #left>
                            <STThumbnail size="large" icon="file-filled" :variant="getRecordCategoryProgress(category) === 1 ? 'success' : 'gray'" :badge="getRecordCategoryProgress(category) === 1 ? 'success' : undefined" badge-variant="success" :progress="getRecordCategoryProgress(category)" />
                        </template>
                        <h3 class="style-title-list">
                            {{ category.name }}
                        </h3>
                        <p v-if="getRecordCategoryProgress(category) === 0" class="style-description">
                            {{ $t('%aj') }}
                        </p>
                        <p v-else-if="getRecordCategoryProgress(category) === 1" class="style-description">
                            {{ $t('%ak') }}
                        </p>
                        <p v-else class="style-description">
                            {{ $t('%Ni') }}
                        </p>

                        <template #right>
                            <span v-if="isEnabled(category)" class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>
                </STList>
            </template>

            <template v-else>
                <ViewRecordCategoryAnswersBox v-for="category in recordCategories" :key="'category-'+category.id" :category="category" :value="notification">
                    <template v-if="isReviewer || notification.status === EventNotificationStatus.Rejected || notification.status === EventNotificationStatus.PartiallyAccepted" #buttons>
                        <button type="button" class="button icon edit" @click="editRecordCategory(category)" />
                    </template>
                </ViewRecordCategoryAnswersBox>
            </template>
        </main>

        <ViewActionsToolbar :actions="actions" />

        <STToolbar v-if="canSubmit">
            <template #right>
                <LoadingButton :loading="isSaving">
                    <button class="button primary" :disabled="!isComplete" type="button" @click="doSubmit">
                        <span v-if="notification.status === EventNotificationStatus.Rejected || notification.status === EventNotificationStatus.PartiallyAccepted" class="icon retry" />
                        <span v-else class="icon success" />

                        <span v-if="notification.status === EventNotificationStatus.Rejected || notification.status === EventNotificationStatus.PartiallyAccepted">{{ $t('%as') }}</span>
                        <span v-else>{{ $t('%at') }}</span>
                    </button>
                </LoadingButton>
            </template>
        </STToolbar>
    </div>
</template>

<script setup lang="ts">
import { SimpleError } from '@stamhoofd/common-errors';
import { ComponentWithProperties, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useEventViewLoaders } from '#events/eventViewLoaders.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { ContextMenu } from '#overlays/ContextMenu.ts';
import { ContextMenuItem } from '#overlays/ContextMenu.ts';
import { ErrorBox } from '#errors/ErrorBox.ts';

import PatchListText from '#audit-logs/components/PatchListText.vue';
import { useAppContext } from '#context/appContext.ts';
import { useAuth } from '#hooks/useAuth.ts';
import ViewRecordCategoryAnswersBox from '#records/components/ViewRecordCategoryAnswersBox.vue';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { ObjectDiffer } from '@stamhoofd/object-differ';
import type { Event } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { EventNotification, EventNotificationStatus, EventNotificationStatusHelper, RecordCategory } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import { useErrors } from '../errors/useErrors';
import type { SecondaryViewAction } from '#navigation/viewActions.ts';
import ViewActionsToolbar from '#navigation/ViewActionsToolbar.vue';
import ViewNavigationBar from '#navigation/ViewNavigationBar.vue';
import type { EventNotificationViewModel } from './classes/EventNotificationViewModel';
import { eventNotificationStatusVisuals } from './eventNotificationStatusVisuals.ts';

const props = withDefaults(
    defineProps<{
        viewModel: EventNotificationViewModel;
    }>(), {

    },
);

const notification = props.viewModel.useNotification();
const errors = useErrors();
const type = props.viewModel.useType();
const present = usePresent();
const eventViewLoaders = useEventViewLoaders();
const auth = useAuth();
const app = useAppContext();
const pop = usePop();
const isReviewer = computed(() => {
    const p = auth.getPermissionsForOrganization(props.viewModel.eventNotification.organization);
    return p?.hasAccessRight(AccessRight.OrganizationEventNotificationReviewer) ?? false;
});
const isComplete = computed(() => {
    return recordCategories.value.every(c => c.isComplete(notification.value));
});
const { save, deleteModel, isSaving } = props.viewModel.useSave();

const diffList = computed(() => {
    return ObjectDiffer.diff(notification.value.acceptedRecordAnswers, notification.value.recordAnswers);
});

const title = computed(() => {
    return type.value.title;
});

const statusVisual = computed(() => eventNotificationStatusVisuals[notification.value.status]);

const recordCategories = computed(() => {
    return RecordCategory.filterCategories(type.value.recordCategories, notification.value);
});

const flattenedRecordCategories = computed(() => {
    return RecordCategory.flattenCategories(type.value.recordCategories, notification.value);
});

function getRootCategory(recordCategory: RecordCategory) {
    // Find root category
    // thsi is required because the flattened versions are not usable for editing
    let rootCategory = recordCategory;
    outerLoop: for (const root of recordCategories.value) {
        if (root.id === recordCategory.id) {
            rootCategory = root;
            break;
        }

        // Check children
        for (const child of root.childCategories) {
            if (child.id === recordCategory.id) {
                rootCategory = root;
                break outerLoop;
            }
        }
    }
    return rootCategory;
}

async function editRecordCategory(recordCategory: RecordCategory) {
    // Find root category
    // thsi is required because the flattened versions are not usable for editing
    const rootCategory = getRootCategory(recordCategory);

    await present({
        components: [
            AsyncComponent(() => import('./EditEventNotificationRecordCategoryView.vue'), {
                viewModel: props.viewModel,
                category: rootCategory,
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

function isEnabled(category: RecordCategory) {
    const rootCategory = getRootCategory(category);

    // Check all previous categories complete
    for (const c of recordCategories.value) {
        if (c === rootCategory) {
            return true;
        }
        if (c.getTotalCompleteRecords(notification.value) !== c.getTotalRecords(notification.value)) {
            return false;
        }
    }
    return true;
}

function getRecordCategoryProgress(category: RecordCategory) {
    const total = category.getTotalRecords(notification.value);
    const completed = category.getTotalCompleteRecords(notification.value);
    if (total === 0) {
        return 0;
    }
    return (completed / total);
}

async function openEvent(event: Event) {
    await present({
        components: [
            AsyncComponent(eventViewLoaders.overview, {
                event,
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function doSubmit() {
    if (!await CenteredMessage.confirm({
        title: $t('%BA'),
        confirmText: $t('%BB'),
        description: $t('%BC'),
        destructive: false,
    })) {
        return;
    }
    try {
        await save(EventNotification.patch({
            status: EventNotificationStatus.Pending,
        }));
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}
async function doAcceptPartially() {
    await present({
        components: [
            AsyncComponent(() => import('#overlays/InputSheet.vue'), {
                title: $t('%Cb'),
                description: $t('%Cc'),
                action: { type: 'action', text: $t('%Cb') },
                placeholder: $t('%YT'),
                defaultValue: notification.value.feedbackText ?? '',
                multiline: true,
                saveHandler: async (value: string) => {
                    if (!value) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: $t('%BH'),
                        });
                    }
                    await save(EventNotification.patch({
                        status: EventNotificationStatus.PartiallyAccepted,
                        feedbackText: value ? value : null,
                    }));
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    });
}

async function doAccept() {
    if (!await CenteredMessage.confirm({
        title: $t('%BD'),
        confirmText: $t('%BE'),
        description: $t('%BC'),
        destructive: false,
    })) {
        return;
    }
    try {
        await save(EventNotification.patch({
            status: EventNotificationStatus.Accepted,
        }));
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}

async function doReject() {
    await present({
        components: [
            AsyncComponent(() => import('#overlays/InputSheet.vue'), {
                title: $t('%BF'),
                description: $t('%BG'),
                action: { type: 'action', text: $t('%aq') },
                placeholder: $t('%BF'),
                defaultValue: notification.value.feedbackText ?? '',
                multiline: true,
                saveHandler: async (value: string) => {
                    if (!value) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: $t('%BH'),
                        });
                    }
                    await save(EventNotification.patch({
                        status: EventNotificationStatus.Rejected,
                        feedbackText: value ? value : null,
                    }));
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    });
}

async function editFeedbackText() {
    await present({
        components: [
            AsyncComponent(() => import('#overlays/InputSheet.vue'), {
                title: $t('%BI'),
                description: $t('%BG'),
                placeholder: $t('%YT'),
                defaultValue: notification.value.feedbackText ?? '',
                multiline: true,
                saveHandler: async (value: string) => {
                    await save(EventNotification.patch({
                        feedbackText: value ? value : null,
                    }));
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    });
}

async function showOriginalAnswers() {
    await present({
        components: [
            AsyncComponent(() => import('./OriginalEventNotificationAnswersView.vue'), {
                viewModel: props.viewModel,
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function doDelete() {
    if (!await CenteredMessage.confirm({
        title: $t('%Zmp', { name: title.value }),
        confirmText: $t('%55'),
        description: $t('%vT'),
        destructive: true,
        availabilityDelay: 2_000,
    })) {
        return;
    }
    try {
        await deleteModel();
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}

async function doDraft() {
    if (!await CenteredMessage.confirm({
        title: $t('%vU'),
        confirmText: $t('%vV'),
    })) {
        return;
    }
    try {
        await save(EventNotification.patch({
            status: EventNotificationStatus.Draft,
        }));
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}

const statusName = (status: EventNotificationStatus) => Formatter.capitalizeFirstLetter(EventNotificationStatusHelper.getName(status));

const statusChanges: Record<EventNotificationStatus, () => Promise<void>> = {
    [EventNotificationStatus.Draft]: doDraft,
    [EventNotificationStatus.Pending]: doSubmit,
    [EventNotificationStatus.Rejected]: doReject,
    [EventNotificationStatus.PartiallyAccepted]: doAcceptPartially,
    [EventNotificationStatus.Accepted]: doAccept,
};

/** A reviewer changes the status of a reviewed notification next to the status instead. */
const canSubmit = computed(() => notification.value.status === EventNotificationStatus.Draft
    || (!isReviewer.value && [EventNotificationStatus.Rejected, EventNotificationStatus.PartiallyAccepted].includes(notification.value.status)));

const canReview = computed(() => isReviewer.value && notification.value.status === EventNotificationStatus.Pending && isComplete.value);

const actions = computed<SecondaryViewAction[]>(() => [
    { name: $t('%aBA'), placement: 'main', enabled: canReview.value, loading: isSaving.value, testId: 'review-notification', action: review },
    { name: $t('%CJ'), icon: 'trash', destructive: true, enabled: isReviewer.value, action: doDelete },
]);

async function review(button: HTMLElement) {
    await new ContextMenu([
        [
            new ContextMenuItem({ name: $t('%am'), icon: 'success', action: doAccept }),
            new ContextMenuItem({ name: $t('%Cb'), icon: 'partially', action: doAcceptPartially }),
            new ContextMenuItem({ name: $t('%aq'), icon: 'canceled', action: doReject }),
        ],
        [
            new ContextMenuItem({ name: $t('Terug naar klad'), icon: 'undo', action: doDraft }),
        ],
    ]).show({ button, xPlacement: 'left', yPlacement: 'top' });
}

/** After the review the status can still change, for example when a rejection was a mistake. */
async function chooseStatus(event: MouseEvent) {
    const others = Object.values(EventNotificationStatus).filter(status => status !== notification.value.status);

    await new ContextMenu([
        others.map(status => new ContextMenuItem({ name: statusName(status), icon: eventNotificationStatusVisuals[status].icon, action: statusChanges[status] })),
    ]).show({ button: event.currentTarget as HTMLElement, xPlacement: 'left', yPlacement: 'bottom' });
}

</script>
