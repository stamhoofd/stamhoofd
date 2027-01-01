<template>
    <ExternalOrganizationContainer :organization-id="event.organizationId" @update="setOrganization">
        <ExternalOrganizationContainer :organization-id="event.group?.organizationId ?? null" :organization-hint="eventOrganization" @update="setGroupOrganization">
            <LoadingViewTransition>
                <div v-if="invitationsCount !== null" class="st-view event-overview">
                    <ViewNavigationBar :actions="eventActions" :title="title" />

                    <main>
                        <ImageComponent v-if="event.meta.coverPhoto" :image="event.meta.coverPhoto" :auto-height="true" class="style-cover-photo" />

                        <p class="style-title-prefix">
                            {{ levelPrefix }}
                        </p>
                        <h1 class="larger">
                            {{ title }}
                        </h1>

                        <template v-if="event.meta.description.html">
                            <div class="description style-wysiwyg gray large" v-rich-text-html="event.meta.description.html" />
                        </template>

                        <EventInfoTable :event="event" />

                        <div v-if="event.group && (!organization || auth.canAccessGroup(event.group, undefined, groupOrganization) || event.group.settings.implicitlyAllowViewRegistrations)" class="container">
                            <STSeparator />
                            <STTitle :level="2">
                                {{ $t('%1EI') }}
                            </STTitle>
                            <STList>
                                <STListItem :selectable="true" class="left-center right-stack" @click="$navigate(Routes.Registrations)">
                                    <template #left>
                                        <span class="icon small group" />
                                    </template>

                                    <h2 class="style-title-list">
                                        {{ $t('%LX') }}
                                    </h2>
                                    <p class="style-description-small">
                                        {{ $t('%LY') }}
                                    </p>
                                    <template #right>
                                        <span v-if="event.group.getMemberCount() !== null && canWriteEvent" class="style-description-small">{{ formatInteger(event.group.getMemberCount()!) }}</span>
                                        <RegistrationCountSpan v-else :filter="getCountFilter(event.group)" class="style-description-small" />
                                        <span class="icon arrow-right-small gray" />
                                    </template>
                                </STListItem>

                                <STListItem v-if="event.group.waitingList && (!organization || auth.canAccessGroup(event.group.waitingList, undefined, groupOrganization) || event.group.waitingList.settings.implicitlyAllowViewRegistrations)" :selectable="true" class="left-center right-stack" @click="$navigate(Routes.WaitingList)">
                                    <template #left>
                                        <span class="icon small clock" />
                                    </template>

                                    <h2 class="style-title-list">
                                        {{ event.group.waitingList.settings.name }}
                                    </h2>
                                    <p class="style-description-small">
                                        {{ $t('%au') }}
                                    </p>
                                    <template #right>
                                        <span v-if="event.group.waitingList.getMemberCount() !== null && canWriteEvent" class="style-description-small">{{ formatInteger(event.group.waitingList.getMemberCount()!) }}</span>
                                        <RegistrationCountSpan v-else :filter="getCountFilter(event.group.waitingList)" class="style-description-small" />
                                        <span class="icon arrow-right-small gray" />
                                    </template>
                                </STListItem>

                                <STListItem v-if="invitationsCount > 0" :selectable="true" class="left-center right-stack" @click="$navigate(Routes.Invitations)">
                                    <template #left>
                                        <span class="icon small email" />
                                    </template>
                                    <h2 class="style-title-list">
                                        {{ $t('%1TY') }}
                                    </h2>
                                    <p class="style-description-small">
                                        {{ $t('%1QH', {group: event.group.settings.name.toString()}) }}
                                    </p>
                                    <template #right>
                                        <span class="style-description-small">{{ formatInteger(invitationsCount) }}</span>
                                        <span class="icon arrow-right-small gray" />
                                    </template>
                                </STListItem>
                            </STList>
                        </div>

                        <AttendanceOverviewBox v-if="hasAttendance" :attendances="attendances" :can-invite="canInvite" :can-take="canWriteEvent" @invite="invite($event.currentTarget as HTMLElement)" @take="takeAttendance" @open="$navigate(Routes.Attendances)" />

                        <div v-if="canWriteEvent" class="container">
                            <hr>
                            <h2>
                                {{ $t('%xU') }}
                            </h2>

                            <STList class="illustration-list">
                                <STListItem :selectable="true" class="left-center" @click="$navigate(Routes.Edit)">
                                    <template #left>
                                        <img src="@stamhoofd/assets/images/illustrations/flag.svg">
                                    </template>
                                    <h2 class="style-title-list">
                                        {{ $t('%Lb') }}
                                    </h2>
                                    <p class="style-description-small">
                                        {{ $t('%av') }}
                                    </p>
                                    <template #right>
                                        <span class="icon arrow-right-small gray" />
                                    </template>
                                </STListItem>

                                <STListItem :selectable="true" class="left-center" @click="editPermissions">
                                    <template #left>
                                        <img src="@stamhoofd/assets/images/illustrations/lock.svg">
                                    </template>
                                    <h2 class="style-title-list">
                                        {{ $t('%Ld') }}
                                    </h2>
                                    <p class="style-description-small">
                                        {{ $t('%Zse') }}
                                    </p>
                                    <template #right>
                                        <span class="icon arrow-right-small gray" />
                                    </template>
                                </STListItem>

                                <STListItem v-if="!event.group && !event.webshopId" :selectable="true" class="left-center" @click="createGroup">
                                    <template #left>
                                        <img src="@stamhoofd/assets/images/illustrations/list.svg">
                                    </template>
                                    <h2 class="style-title-list">
                                        {{ $t('%1Aj') }}
                                    </h2>
                                    <p class="style-description-small">
                                        {{ $t('%16Z') }}
                                    </p>
                                    <template #right>
                                        <span class="icon arrow-right-small gray" />
                                    </template>
                                </STListItem>

                                <STListItem v-if="!event.group && !event.webshopId" :selectable="true" class="left-center" @click="linkWebshop">
                                    <template #left>
                                        <img src="@stamhoofd/assets/images/illustrations/cart.svg">
                                    </template>
                                    <h2 class="style-title-list">
                                        {{ $t('%1Ak') }}
                                    </h2>
                                    <p class="style-description-small">
                                        {{ $t('%1Al') }}
                                    </p>
                                    <template #right>
                                        <span class="icon arrow-right-small gray" />
                                    </template>
                                </STListItem>

                                <STListItem v-if="event.group" :selectable="true" class="left-center" @click="$navigate(Routes.EditGroup)">
                                    <template #left>
                                        <img src="@stamhoofd/assets/images/illustrations/list.svg">
                                    </template>
                                    <h2 class="style-title-list">
                                        {{ $t('%aw') }}
                                    </h2>
                                    <p class="style-description-small">
                                        {{ $t('%ax') }}
                                    </p>
                                    <template #right>
                                        <span class="icon arrow-right-small gray" />
                                    </template>
                                </STListItem>

                                <STListItem v-if="event.group" :selectable="true" class="left-center" @click="$navigate(Routes.EditEmails)">
                                    <template #left>
                                        <img src="@stamhoofd/assets/images/illustrations/email-template.svg">
                                    </template>
                                    <h2 class="style-title-list">
                                        {{ $t('%1DD') }}
                                    </h2>
                                    <p class="style-description-small">
                                        {{ $t('%ay') }}
                                    </p>
                                    <template #right>
                                        <span class="icon arrow-right-small gray" />
                                    </template>
                                </STListItem>

                                <STListItem v-if="event.webshopId" :selectable="canEditWebshopHere" class="left-center right-stack" @click="canEditWebshopHere ? $navigate(Routes.Webshop) : null">
                                    <template #left>
                                        <img src="@stamhoofd/assets/images/illustrations/cart.svg">
                                    </template>
                                    <h2 v-if="!webshop || event.name.values.includes(webshop.meta.name.toString())" class="style-title-list">
                                        {{ $t('%1Ag') }}
                                    </h2>
                                    <h2 v-else class="style-title-list">
                                        {{ webshop.meta.name ?? $t('%Gr') }}
                                    </h2>
                                    <p v-if="canEditWebshopHere" class="style-description-small">
                                        {{ $t('%1Ah') }}
                                    </p>
                                    <p v-else-if="webshop" class="style-description-small">
                                        {{ $t('%1CC') }}
                                    </p>
                                    <p v-else class="style-description-small">
                                        {{ $t('%1CD') }}
                                    </p>
                                    <template #right>
                                        <button v-if="canWriteEvent" v-tooltip="$t('%1Ai')" class="button icon unlink" type="button" @click.stop="unlinkWebshop" />
                                        <span v-if="canEditWebshopHere" class="icon arrow-right-small gray" />
                                    </template>
                                </STListItem>

                                <template v-if="eventOrganization">
                                    <EventNotificationRow v-for="type of event.getEventNotificationTypes(platform)" :key="type.id" class="container" :type="type" :event="event" :organization="eventOrganization" />
                                </template>
                            </STList>
                        </div>
                    </main>
                </div>
            </LoadingViewTransition>
        </ExternalOrganizationContainer>
    </ExternalOrganizationContainer>
</template>

<script setup lang="ts">
import { RichTextHtmlDirective as vRichTextHtml } from '#directives/RichTextHtmlDirective.ts';
import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import { AsyncComponent, LoadComponent } from '#containers/AsyncComponent.ts';
import PromiseView from '#containers/PromiseView.vue';
import EventNotificationRow from '#event-notifications/components/EventNotificationRow.vue';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import type { AutoEncoderPatchType, Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, deepSetArray, PatchableArray } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors, SimpleErrors } from '@stamhoofd/common-errors';
import { ComponentWithProperties, defineRoute, NavigationController, useNavigate, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { useFetchOrganizationPeriodForGroup } from '#hooks/networking/useFetchOrganizationPeriodForGroup';
import { usePatchOrganizationPeriod } from '#hooks/networking/usePatchOrganizationPeriod';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { Organization } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { DarkMode, EmailTemplate, EmailTemplateType, Event, getAppHost, Group, GroupSettings, GroupStatus, LimitedFilteredRequest, mergeFilters, OrganizationRegistrationPeriod, PrivateWebshop, TranslatedString, WaitingListType, WebshopMetaData, WebshopPreview, WebshopStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import ExternalOrganizationContainer from '../containers/ExternalOrganizationContainer.vue';
import { useLoadOrganization } from '#groups/hooks/useExternalOrganization.ts';
import LoadingViewTransition from '../containers/LoadingViewTransition.vue';

import { useEventsObjectFetcher } from '#fetchers/useEventsObjectFetcher.ts';
import { useRegistrationInvitationsObjectFetcher } from '../fetchers/useRegistrationInvitationsObjectFetcher';

import { useEventPermissions } from '#events/composables/useEventPermissions.ts';
import { useAuth } from '#hooks/useAuth.ts';
import ViewNavigationBar from '#navigation/ViewNavigationBar.vue';
import type { SecondaryViewAction } from '#navigation/viewActions.ts';
import { useContext } from '#hooks/useContext.ts';
import { useGlobalEventListener } from '#hooks/useGlobalEventListener.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useChooseOrganizationMembersForGroup } from '#members/checkout/useCheckoutRegisterItem.ts';
import RegistrationCountSpan from '#members/components/RegistrationCountSpan.vue';

import { useRequiredRegistrationsFilter } from '#registrations/classes/getRequiredRegistrationsFilter.ts';
import { useRegistrationInvitationEventListener } from '#registrations/classes/useRegistrationInvitationEventListener.ts';
import { CenteredMessage } from '../overlays/CenteredMessage';
import { ContextMenu, ContextMenuItem } from '../overlays/ContextMenu';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

import { useInfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import { countAll } from '#tables/classes/ObjectFetcher.ts';
import ImageComponent from '../views/ImageComponent.vue';

import EventInfoTable from './components/EventInfoTable.vue';
import { useCreateEventGroup } from './composables/createEventGroup';
import type { EventPeriodProblem } from './composables/useEventPeriodProblem';
import { useGetEventPeriodProblem } from './composables/useEventPeriodProblem';
import { buildTranslatedUrl } from '#containers/TranslatedUrl.ts';
import { useEventWebshopViewLoaders } from './eventWebshopViewLoaders.ts';
import { hasAttendanceAnswers, isAttendanceAnswerOpen } from '@stamhoofd/structures/attendance/attendanceAnswerPeriod.js';
import { hasAttendanceFeature } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import AttendanceOverviewBox from '../attendance/AttendanceOverviewBox.vue';
import { confirmTakeAttendance } from '../attendance/confirmTakeAttendance.ts';
import { useAttendanceEmails } from '../attendance/useAttendanceEmails.ts';
import { useEventAttendances } from '../attendance/useEventAttendances.ts';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';

const props = defineProps<{
    event: Event;
    onSaveDuplicate?: (event: Event) => void;
}>();

const webshopViewLoaders = useEventWebshopViewLoaders();

const title = computed(() => props.event.name.toString());
const $navigate = useNavigate();
const organization = useOrganization();
const context = useContext();
const platform = usePlatform();
const pop = usePop();
const auth = useAuth();
const createEventGroup = useCreateEventGroup();
const eventOrganization: Ref<Organization | null> = ref(null);
const getEventPeriodProblem = useGetEventPeriodProblem(eventOrganization);
const owner = useRequestOwner();
const invitationsCount = ref<number | null>(props.event.group ? null : 0);

// @ts-ignore Something wrong with Vue converting structures to refs, causes too large types and causes a ts error "Type instantiation is excessively deep and possibly infinite."
const webshop = computed<WebshopPreview | null>(() => {
    if (!props.event.webshopId) {
        return null;
    }
    if (loadedWebshop.value) {
        return loadedWebshop.value;
    }
    return (eventOrganization.value?.webshops.find(w => w.id === props.event.webshopId) as any as WebshopPreview | undefined) ?? null;
});
const loadedWebshop = ref<WebshopPreview | null>(null);
let didLoadWebshop = false;
const loadingWebshop = ref(false);

function setOrganization(o: Organization) {
    eventOrganization.value = o;
    loadWebshop().catch(reportCaughtException('browser.components.event_overview'));
}

const canEditWebshopHere = computed(() => {
    return !!props.event.webshopId && !!webshop.value && webshop.value.organizationId === organization.value?.id;
});

watch(() => props.event.webshopId, () => {
    // Reset webshop when the event's webshopId changes
    loadedWebshop.value = null;
    didLoadWebshop = false;
    loadingWebshop.value = false;
    loadWebshop().catch(reportCaughtException('browser.components.event_overview'));
});

onMounted(() => {
    if (props.event.webshopId && !props.event.organizationId) {
        // Load the webshop of national events
        loadWebshop().catch(reportCaughtException('browser.components.event_overview'));
    }
});

async function loadWebshop() {
    if (!props.event.webshopId) {
        return;
    }
    if (didLoadWebshop) {
        return;
    }
    const loaded = groupOrganization.value?.webshops.find(w => w.id === props.event.webshopId) ?? organization.value?.webshops.find(w => w.id === props.event.webshopId) ?? null;
    if (loaded) {
        console.error('Webshop already loaded', loaded);
        loadedWebshop.value = loaded;
        return;
    }

    const organizationId = props.event.organizationId ?? organization.value?.id ?? null;
    didLoadWebshop = true;
    loadingWebshop.value = true;

    // Fetch webshop by id
    try {
        const response = await context.value.getAuthenticatedServerForOrganization(organizationId).request({
            method: 'GET',
            path: '/webshop/' + props.event.webshopId,
            decoder: WebshopPreview as Decoder<WebshopPreview>,
            shouldRetry: true,
            owner,
        });
        loadedWebshop.value = response.data;
    } catch (e) {
        reportBrowserException('browser.components.event_overview', e);
        console.error('Failed to load webshop', e);
    }
    loadingWebshop.value = false;
}

const groupOrganization: Ref<Organization | null> = ref(null);

function setGroupOrganization(o: Organization) {
    groupOrganization.value = o;
}

const eventPermissions = useEventPermissions();
const canWriteEvent = computed(() => auth.canWriteEventForOrganization(props.event, eventOrganization.value));

// Roles are edited in the scope the event belongs to: organization roles for an organization event, platform roles for a national event.
async function editPermissions() {
    if (!canWriteEvent.value) {
        Toast.error($t('%Zy5')).show();
        return;
    }
    if (props.event.organizationId === (organization.value?.id ?? null)) {
        await $navigate(Routes.EditPermissions);
        return;
    }
    if (props.event.organizationId === null) {
        Toast.info($t('%Zy6')).show();
        return;
    }
    Toast.info($t('%Zy2', { organization: eventOrganization.value?.name ?? $t('de organiserende #groep') })).show();
}

const patchOrganizationPeriod = usePatchOrganizationPeriod();

const levelPrefix = computed(() => {
    const prefixes: string[] = [];

    if (props.event.organizationId === null) {
        if (props.event.meta.organizationTagIds !== null) {
            const tagNames = platform.value?.config.tags.filter(t => props.event.meta.organizationTagIds?.includes(t.id)).map(t => t.name);
            prefixes.push(...tagNames);
        } else {
            prefixes.push($t('%XF'));
        }
    } else {
        if (eventOrganization.value?.id === organization.value?.id) {
            // skip
        } else {
            // Name of the organization
            prefixes.push(eventOrganization.value?.name ?? props.event.organizationId);
        }
    }

    const base = Formatter.joinLast(prefixes, ', ', ' ' + $t('%M1') + ' ');

    if (groupOrganization.value && props.event.organizationId === null) {
        return `${base} (via ${groupOrganization.value.name})`;
    }

    return base;
});

const link = computed(() => {
    let registrationHost: string;

    if (!eventOrganization.value) {
        if (STAMHOOFD.userMode !== 'platform') {
            return '';
        }
        registrationHost = getAppHost('registration', null, false);
    } else {
        registrationHost = eventOrganization.value.getRegistrationHost(false);
    }

    const url = buildTranslatedUrl({ nl: 'activiteiten', fr: 'activites', en: 'activities' });
    return `https://${registrationHost}/${url[$getLanguage()] ?? url['']}/${props.event.slug}`;
});

enum Routes {
    Registrations = 'inschrijvingen',
    WaitingList = 'wachtlijst',
    Edit = 'instellingen',
    EditGroup = 'inschrijvingsinstellingen',
    EditEmails = 'emails',
    EditPermissions = 'toegangsbeheer',
    Webshop = 'webshop',
    Invitations = 'Invitations',
    Attendances = 'aanwezigheden',
    TakeAttendance = 'aanwezigheden-opnemen',
}

const attendances = useEventAttendances(props.event);
const { invite: inviteForAttendance, email: emailAttendances } = useAttendanceEmails();
// National events don't have attendance: a member would see thousands of strangers
const hasAttendance = computed(() => props.event.organizationId !== null && props.event.meta.attendanceEnabled && hasAttendanceFeature({
    platform: platform.value,
    organization: eventOrganization.value ?? (props.event.organizationId === organization.value?.id ? organization.value : null),
}));
async function takeAttendance() {
    if (await confirmTakeAttendance(attendances)) {
        await $navigate(Routes.TakeAttendance);
    }
}

const canInvite = computed(() => hasAttendance.value
    && hasAttendanceAnswers(props.event)
    && props.event.startDate > new Date()
    && isAttendanceAnswerOpen(props.event)
    && !attendances.isTaken
    && !attendances.isForbidden
    && canEmailMembers.value);
// In another organization than the one of the event, there are no senders for these members
const canEmailMembers = computed(() => auth.canSendEmails() && props.event.organizationId === organization.value?.id);

async function invite(button: HTMLElement) {
    try {
        const list = await attendances.load();
        await inviteForAttendance(button, {
            event: props.event,
            link: link.value,
            senderName: eventOrganization.value?.name ?? '',
            attendances: list.attendances,
        });
    } catch (e) {
        Toast.fromError(e).show();
    }
}

const loadOrganization = useLoadOrganization();

/** After opening the url of the attendance, the organization can still be loading. */
async function getEventOrganization(): Promise<Organization> {
    eventOrganization.value ??= props.event.organizationId === organization.value?.id
        ? organization.value!
        : await loadOrganization(props.event.organizationId!);
    return eventOrganization.value;
}

defineRoute({
    url: Routes.Attendances,
    component: async () => (await import('../attendance/AttendancesView.vue')).default,
    defaultProperties: async () => {
        const [{ meta }] = await Promise.all([getEventOrganization(), attendances.load({ maxAge: 10_000 })]);
        return {
            attendances,
            allowMaybe: meta.attendanceMaybe,
            canWrite: canWriteEvent.value,
            onEmail: canEmailMembers.value ? emailAttendances : undefined,
        };
    },
});

defineRoute({
    url: Routes.TakeAttendance,
    component: async () => (await import('../attendance/TakeAttendanceView.vue')).default,
    defaultProperties: async () => ({ attendances, allowMaybe: (await getEventOrganization()).meta.attendanceMaybe }),
});

const { getRequiredRegistrationsFilter } = useRequiredRegistrationsFilter();

function getCountFilter(g: Group) {
    return mergeFilters([
        {
            groupId: g.id,
        },
        getRequiredRegistrationsFilter({ group: g }, true),
    ]);
}

defineRoute({
    url: Routes.Registrations,
    component: async () => (await import('../registrations/RegistrationsTableView.vue')).default,
    defaultProperties: () => {
        if (!props.event.group) {
            throw new Error('No group found');
        }

        return {
            organization: eventOrganization.value,
            group: props.event.group,
            dateRange: {
                start: props.event.startDate,
                end: props.event.endDate,
            },
        };
    },
});

defineRoute({
    url: 'uitnodigingen',
    name: Routes.Invitations,
    component: async () => (await import('#registrations/RegistrationInvitationsTableView.vue')).default,
    defaultProperties: () => {
        if (!props.event.group) {
            throw new Error('No group found');
        }

        return {
            group: props.event.group,
            estimatedRows: invitationsCount.value,
            updateTotal: (total: number | null) => {
                if (total !== null) {
                    invitationsCount.value = total;
                }
            },
        };
    },
});

defineRoute({
    url: Routes.WaitingList,
    component: async () => (await import('../registrations/RegistrationsTableView.vue')).default,
    defaultProperties: () => {
        if (!props.event.group || !props.event.group.waitingList) {
            throw new Error('No waiting list found');
        }
        return {
            organization: eventOrganization.value,
            group: props.event.group.waitingList,
            dateRange: {
                start: props.event.startDate,
                end: props.event.endDate,
            },
        };
    },
});

defineRoute({
    url: Routes.Edit,
    component: async () => (await import('./EditEventView.vue')).default,
    present: 'popup',
    defaultProperties: () => {
        return {
            event: props.event,
            isNew: false,
        };
    },
});

defineRoute({
    url: Routes.EditGroup,
    component: async () => (await import('../groups/EditGroupView.vue')).default,
    present: 'popup',
    defaultProperties: async () => {
        if (!props.event.group) {
            throw new Error('Missing group');
        }

        const group = props.event.group;
        const period = await prepareOrganizationPeriod(group);

        return {
            period,
            groupId: props.event.group.id,
            isMultiOrganization: !props.event.organizationId,
            organizationHint: eventOrganization.value ?? groupOrganization.value,
            isNew: false,
            showToasts: true,
            saveHandler: async (patch: AutoEncoderPatchType<OrganizationRegistrationPeriod>) => {
                const updatedPeriod = await patchOrganizationPeriod(period, patch, {
                    organizationId: group.organizationId,
                });

                const updatedGroup = updatedPeriod.groups.find(g => g.id === group.id);
                if (updatedGroup) {
                    group.deepSet(updatedGroup);

                    if (updatedGroup.deletedAt) {
                        props.event.group = null;
                    }
                } else {
                    // Possibly only the event waiting list has changed
                    console.warn('Group not found in updated period', group.id, updatedPeriod.groups);

                    if (props.event.group?.waitingList) {
                        const waitingList = props.event.group?.waitingList;
                        const updatedWaitingList = updatedPeriod.groups.find(g => g.id === waitingList.id);
                        if (updatedWaitingList) {
                            waitingList.deepSet(updatedWaitingList);

                            // deepSet copies parentGroup (null on a standalone-decoded group), restore the back-reference
                            waitingList.parentGroup = props.event.group;

                            if (updatedWaitingList.deletedAt) {
                                props.event.group.waitingList = null;
                            }
                        }
                    }
                }
            },
        };
    },
});

defineRoute({
    url: Routes.EditPermissions,
    component: async () => (await import('#admins/EditResourceRolesView.vue')).default,
    present: 'popup',
    defaultProperties: () => {
        return {
            description: $t('%Zsn'),
            resource: {
                id: props.event.id,
                name: props.event.getNameWithPeriod(),
                type: PermissionsResourceType.Events,
            },
        };
    },
});

defineRoute({
    url: Routes.EditEmails,
    component: async () => (await import('#email/EditEmailTemplatesView.vue')).default,
    present: 'popup',
    defaultProperties: () => {
        if (!props.event.group) {
            throw new Error('Missing group');
        }

        return {
            groups: props.event.group.waitingList ? [props.event.group, props.event.group.waitingList] : [props.event.group],
            allowEditGenerated: false,
            types: [
                EmailTemplateType.RegistrationConfirmation,
            ],
        };
    },
});

defineRoute({
    url: Routes.Webshop,
    // eslint-disable-next-line stamhoofd/async-route-components -- Keep the injected import loader intact for chunk retries.
    component: webshopViewLoaders.overview,
    defaultProperties: () => {
        if (!webshop.value) {
            throw new Error('Webshop not found');
        }

        return {
            preview: webshop.value,
        };
    },
});

const chooseOrganizationMembersForGroup = useChooseOrganizationMembersForGroup();
const prepareOrganizationPeriod = useFetchOrganizationPeriodForGroup();

const present = usePresent();
async function createWebshop() {
    if (!auth.hasAccessRight(AccessRight.OrganizationCreateWebshops)) {
        Toast.warning($t('%1Am')).show();
        return;
    }

    await present({
        components: [
            await LoadComponent(
                webshopViewLoaders.edit,
                {
                    initialWebshop: PrivateWebshop.create({
                        meta: WebshopMetaData.create({
                            name: props.event.name.clone(),
                            description: props.event.meta.description,
                            coverPhoto: props.event.meta.coverPhoto,
                            darkMode: DarkMode.Auto,
                        }),
                    }),
                    savedHandler: async (webshop: PrivateWebshop) => {
                        await directPatch(
                            Event.patch({
                                id: props.event.id,
                                webshopId: webshop.id,
                            }),
                        );
                        Toast.success($t('%1An')).show();
                        await nextTick();
                        await $navigate(
                            Routes.Webshop,
                        );
                    },
                },
            ),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function unlinkWebshop() {
    if (!await CenteredMessage.confirm({
        title: $t('%1Ao'),
        confirmText: $t('%1Ap'),
        description: $t('%1Aq'),
    })) {
        return;
    }

    try {
        await directPatch(
            Event.patch({
                id: props.event.id,
                webshopId: null,
            }),
        );
    } catch (e) {
        Toast.fromError(e).show();
    }
}

async function linkWebshop(event: MouseEvent) {
    const org = eventOrganization.value ?? organization.value;
    if (!org) {
        Toast.warning($t('%1CE')).show();
        return;
    }

    const contextMenu = new ContextMenu([
        [
            new ContextMenuItem({
                icon: 'add',
                name: 'Nieuwe webshop',
                action: async () => {
                    await createWebshop();
                },
            }),
            new ContextMenuItem({
                name: 'Bestaande webshop koppelen',
                disabled: !org || org.webshops.length === 0,
                childMenu: new ContextMenu([
                    org.webshops.filter(w => w.meta.status !== WebshopStatus.Archived).map(webshop => new ContextMenuItem({
                        name: webshop.meta.name.toString(),
                        action: async () => {
                            try {
                                await directPatch(
                                    Event.patch({
                                        id: props.event.id,
                                        webshopId: webshop.id,
                                    }),
                                );
                                Toast.success($t('%1Ar')).show();
                            } catch (e) {
                                Toast.fromError(e).show();
                            }
                        },
                    })),
                    org.webshops.filter(w => w.meta.status === WebshopStatus.Archived).map(webshop => new ContextMenuItem({
                        name: webshop.meta.name.toString(),
                        action: async () => {
                            try {
                                await directPatch(
                                    Event.patch({
                                        id: props.event.id,
                                        webshopId: webshop.id,
                                    }),
                                );
                                Toast.success($t('%1Ar')).show();
                            } catch (e) {
                                Toast.fromError(e).show();
                            }
                        },
                    })),
                ]),
            }),
        ],
    ]);
    await contextMenu.show({
        button: event.currentTarget as HTMLElement,
        xPlacement: 'left',
    });
}

async function directPatch(patch: AutoEncoderPatchType<Event>, event: Event = props.event) {
    patch.id = event.id;

    const arr = new PatchableArray() as PatchableArrayAutoEncoder<Event>;
    arr.addPatch(patch);

    const response = await context.value.authenticatedServer.request({
        method: 'PATCH',
        path: '/events',
        body: arr,
        decoder: new ArrayDecoder(Event as Decoder<Event>),
    });

    // Make sure original event is patched
    deepSetArray([event], response.data);
}

function eventPeriodProblemText(problem: EventPeriodProblem) {
    if (problem.type === 'missing-period') {
        return $t('%ZrM');
    }

    return $t('%Zro', { period: problem.periodName });
}

async function createGroup() {
    // Asking to confirm is pointless when the group can't be created anyway
    try {
        const problem = await getEventPeriodProblem(props.event.startDate);

        if (problem) {
            Toast.error(eventPeriodProblemText(problem)).setHide(20 * 1000).show();
            return;
        }
    } catch (e) {
        // Best effort: let the backend refuse it instead
        reportBrowserException('browser.components.event_overview', e);
        console.error(e);
    }

    if (!await CenteredMessage.confirm({
        title: $t('%16b'),
        confirmText: $t('%16Y'),
        description: $t('%16c'),
        destructive: false,
    })) {
        return;
    }

    try {
        await createEventGroup(props.event, async (group: Group) => {
            // Set event group and save
            const patch = Event.patch({
                id: props.event.id,
                group: group,
            });

            await directPatch(patch);

            // Navigate to the new group settings
            // $navigate(Routes.EditGroup).catch(console.error);
        });
    } catch (e) {
        Toast.fromError(e).show();
    }
}

const eventActions = computed<SecondaryViewAction[]>(() => [
    { name: $t('Aanwezigheden opnemen'), icon: 'check-list-filled', enabled: hasAttendance.value && canWriteEvent.value && !attendances.isForbidden, action: takeAttendance },
    { name: $t('Uitnodigen via e-mail'), icon: 'email', enabled: canInvite.value, action: invite },
    { name: $t('%b0'), icon: 'add', enabled: !!props.event.group && auth.canRegisterMembersInGroup(props.event.group, groupOrganization.value), action: addMembers },
    { name: $t('%az'), icon: 'link', enabled: props.event.meta.visible, action: copyLink },
    { name: $t('%1Ka'), icon: 'copy', enabled: canWriteEvent.value && !!props.onSaveDuplicate && eventPermissions.canUseType(props.event, props.event.typeId), action: () => duplicateEvent().catch(reportCaughtException('browser.events.duplicate')) },
]);

async function copyLink() {
    try {
        await navigator.clipboard.writeText(link.value);
        Toast.success($t('%V7')).show();
    } catch (e) {
        console.error(e);
        Toast.error($t('%aSe', { link: link.value })).show();
    }
}

async function addMembers() {
    if (!props.event.group) {
        return;
    }

    if (!organization.value) {
        Toast.warning($t('%ya')).show();
        return;
    }

    await chooseOrganizationMembersForGroup({
        members: [],
        group: props.event.group,
    });
}

const objectFetcher = useEventsObjectFetcher();
const fetcher = useInfiniteObjectFetcher<Event>(objectFetcher);

async function loadEvent(event: Event): Promise<Event> {
    const events = await fetcher.objectFetcher.fetch(
        new LimitedFilteredRequest({
            filter: {
                id: event.id,
            },
            limit: 1,
            sort: [],
        }),
    );

    if (events.results.length === 1) {
        return events.results[0];
    }
    Toast.error($t('%yc')).show();
    throw new Error('Event not found');
}

/**
 * Creating a waiting list requires full access to the organization of the group (also checked by the backend).
 */
function canCreateWaitingList() {
    const organization = groupOrganization.value ?? eventOrganization.value;
    if (!organization) {
        return true;
    }
    return auth.getPermissionsForOrganization(organization)?.hasFullAccess() ?? false;
}

/**
 * Without a waiting list, 'All' sends everyone to a waiting list that does not exist, so nobody could register.
 * 'ExistingMembersFirst' is kept: without a waiting list it means that only existing members can register.
 */
function waitingListTypeWithoutWaitingList(type: WaitingListType) {
    if (type === WaitingListType.All) {
        return WaitingListType.None;
    }
    return type;
}

async function duplicateEvent() {
    if (!props.onSaveDuplicate) {
        return;
    }

    let copyWaitingList = true;
    if (props.event.group?.waitingList && !canCreateWaitingList()) {
        if (!await CenteredMessage.confirm({
            title: $t('%aAJ'),
            description: $t('%a9x'),
            confirmText: $t('%aA9'),
            cancelText: $t('%1Lh'),
        })) {
            return;
        }
        copyWaitingList = false;
    }

    /**
     * Creates a copy of the waiting list and links it to the (already created) group of the duplicated event.
     * Uses the same request as adding a waiting list in the group settings, so the backend copies the
     * restrictions of the event to the new waiting list.
     */
    async function duplicateWaitingListForGroup(event: Event, group: Group, waitingListToDuplicate: Group): Promise<Group> {
        const clonedWaitingList = waitingListToDuplicate.clone();
        const waitingList = Group.create({
            ...clonedWaitingList,
            id: undefined,
            organizationId: group.organizationId,
            periodId: group.periodId,
            eventId: event.id,
            stockReservations: [],
            settings: GroupSettings.create({
                ...clonedWaitingList.settings,
                period: undefined,
                name: TranslatedString.create($t('%yh') + ' ' + event.name.toString()),
            }),
            createdAt: undefined,
        });

        const groups: PatchableArrayAutoEncoder<Group> = new PatchableArray();
        groups.addPut(waitingList);
        groups.addPatch(Group.patch({
            id: group.id,
            waitingList,
        }));

        const organizationPeriod = await prepareOrganizationPeriod(group);
        try {
            await patchOrganizationPeriod(organizationPeriod, OrganizationRegistrationPeriod.patch({
                id: organizationPeriod.id,
                groups,
            }), {
                organizationId: group.organizationId,
            });
        } catch (e) {
            await deleteUnlinkedWaitingList(organizationPeriod, group, waitingList);
            throw e;
        }

        group.waitingList = waitingList;
        return waitingList;
    }

    /**
     * Creating and linking the waiting list are not atomic: when linking fails, the created waiting list
     * would stay behind unused and show up in the waiting list choices of other groups.
     */
    async function deleteUnlinkedWaitingList(organizationPeriod: OrganizationRegistrationPeriod, group: Group, waitingList: Group) {
        const groups: PatchableArrayAutoEncoder<Group> = new PatchableArray();
        groups.addDelete(waitingList.id);

        try {
            await patchOrganizationPeriod(organizationPeriod, OrganizationRegistrationPeriod.patch({
                id: organizationPeriod.id,
                groups,
            }), {
                organizationId: group.organizationId,
            });
        } catch (e) {
            // Expected when the waiting list was never created
            console.error(e);
        }
    }

    async function resetWaitingListType(event: Event, group: Group) {
        const type = waitingListTypeWithoutWaitingList(group.settings.waitingListType);
        if (type === group.settings.waitingListType) {
            return;
        }

        try {
            await directPatch(Event.patch({
                group: Group.patch({
                    settings: GroupSettings.patch({
                        waitingListType: type,
                    }),
                }),
            }), event);
        } catch (e) {
            // The caller already shows that the waiting list could not be copied
            console.error(e);
        }
    }

    /**
     * Returns false when the user cancelled the duplication because the registration group
     * could not be copied: the duplicated event is deleted again in that case.
     */
    async function duplicateGroupForEvent(event: Event, groupToDuplicate: Group, emailTemplates: EmailTemplate[]): Promise<boolean> {
        let duplicateGroup: Group | undefined;

        try {
            const clonedGroup = groupToDuplicate.clone();
            const period = eventOrganization.value?.period.period;

            duplicateGroup = Group.create({
                ...clonedGroup,
                id: undefined,
                periodId: period?.id,
                stockReservations: [],
                // Gets its own copy below. A waiting list shared by two events would get the
                // restrictions (age, required groups...) of whichever event was saved last.
                waitingList: null,
                settings: GroupSettings.create({
                    ...clonedGroup.settings,
                    eventId: event.id,
                    period: undefined,
                    name: event.name,
                    waitingListType: copyWaitingList ? clonedGroup.settings.waitingListType : waitingListTypeWithoutWaitingList(clonedGroup.settings.waitingListType),
                }),
                createdAt: undefined,
                status: GroupStatus.Closed,

            });

            // Set event group and save
            const patch = Event.patch({
                id: event.id,
                group: duplicateGroup,
            });

            await directPatch(patch, event);
        } catch (e) {
            reportBrowserException('browser.components.event_overview', e);
            console.error(e);

            // The backend refuses to create the group when the registration period that
            // contains the event's start date is locked or not accessible (e.g. when
            // duplicating an event from an old period). Give the user the choice between
            // duplicating without the registration settings or cancelling the duplication.
            const errors = isSimpleError(e) ? new SimpleErrors(e) : (isSimpleErrors(e) ? e : null);

            if (errors !== null && (errors.hasCode('invalid_period') || errors.hasCode('permission_denied'))) {
                let human = errors.getHuman();
                if (!human.endsWith('.')) {
                    human += '.';
                }
                if (await CenteredMessage.confirm({
                    title: $t('%ZeN'),
                    description: human + ' ' + $t('%ZeI'),
                    confirmText: $t('%ZeR'),
                    cancelText: $t('%1Lh'),
                })) {
                    return true;
                }

                // Delete the duplicated event again
                try {
                    const arr = new PatchableArray() as PatchableArrayAutoEncoder<Event>;
                    arr.addDelete(event.id);

                    await context.value.authenticatedServer.request({
                        method: 'PATCH',
                        path: '/events',
                        body: arr,
                        decoder: new ArrayDecoder(Event as Decoder<Event>),
                        shouldRetry: false,
                    });

                    GlobalEventBus.sendEvent('event-deleted', event).catch(reportCaughtException('browser.application.event_listener'));
                } catch (deleteError) {
                    reportBrowserException('browser.components.event_overview', deleteError);
                    console.error(deleteError);
                    Toast.fromError(deleteError).show();
                }

                return false;
            }

            Toast.fromError(e).show();
            return true;
        }

        if (!duplicateGroup) {
            return true;
        }

        const groupIdMap = new Map([[groupToDuplicate.id, duplicateGroup.id]]);

        if (copyWaitingList && groupToDuplicate.waitingList && event.group) {
            try {
                const duplicateWaitingList = await duplicateWaitingListForGroup(event, event.group, groupToDuplicate.waitingList);
                groupIdMap.set(groupToDuplicate.waitingList.id, duplicateWaitingList.id);
            } catch (e) {
                reportBrowserException('browser.components.event_overview', e);
                console.error(e);
                await resetWaitingListType(event, event.group);
                new Toast($t('%aAM'), 'warning').show();
            }
        }

        // Copy email templates
        try {
            const patchedArray: PatchableArrayAutoEncoder<EmailTemplate> = new PatchableArray();
            for (const t of emailTemplates) {
                const groupId = t.groupId ? groupIdMap.get(t.groupId) : undefined;
                if (!groupId) {
                    // Skip default templates
                    continue;
                }

                // Create a new duplicate
                const template = EmailTemplate.create({
                    ...t,
                    groupId,
                    id: undefined,
                });
                patchedArray.addPut(template);
            }

            if (patchedArray.getPuts().length > 0) {
                await context.value.authenticatedServer.request({
                    method: 'PATCH',
                    path: '/email-templates',
                    body: patchedArray,
                    shouldRetry: false,
                    owner,
                });
            }
        } catch (e) {
            reportBrowserException('browser.components.event_overview', e);
            console.error(e);
            new Toast($t('%aAL'), 'warning').show();
        }

        return true;
    }

    const displayedComponent = new ComponentWithProperties(NavigationController, {
        root: new ComponentWithProperties(PromiseView, {
            promise: async () => {
                try {
                    // Make sure we have an up to date event
                    const fetchedEvent = await loadEvent(props.event);

                    const duplicateEvent = Event.create({
                        ...fetchedEvent.clone(),
                        // will be set later
                        group: null,
                        webshopId: null,
                        createdAt: new Date(),
                        updatedAt: new Date(),
                        id: undefined,
                    });

                    let templates: EmailTemplate[] = [];

                    if (fetchedEvent.group) {
                        // Also the templates of the waiting list, when it is copied as well
                        const groupIds = [fetchedEvent.group.id];
                        if (copyWaitingList && fetchedEvent.group.waitingList) {
                            groupIds.push(fetchedEvent.group.waitingList.id);
                        }

                        const response = await context.value.authenticatedServer.request({
                            method: 'GET',
                            path: '/email-templates',
                            query: { groupIds },
                            shouldRetry: false,
                            owner,
                            decoder: new ArrayDecoder(EmailTemplate as Decoder<EmailTemplate>),
                        });
                        templates = response.data;
                    }

                    return AsyncComponent(() => import('./EditEventView.vue'), {
                        event: duplicateEvent,
                        isNew: true,
                        callback: async () => {
                            if (fetchedEvent.group) {
                                if (!await duplicateGroupForEvent(duplicateEvent, fetchedEvent.group, templates)) {
                                    // The user cancelled the duplication and the event was deleted again
                                    return;
                                }
                            }

                            if (props.onSaveDuplicate) {
                                props.onSaveDuplicate(duplicateEvent);
                            }
                        },
                    });
                } catch (e) {
                    Toast.fromError(e).show();
                    throw e;
                }
            },
        }),
    });

    present({
        animated: true,
        adjustHistory: true,
        modalDisplayStyle: 'popup',
        components: [
            displayedComponent,
        ],
    }).catch(reportCaughtException('browser.navigation.present'));
}

const invitationsFetcher = useRegistrationInvitationsObjectFetcher(props.event.group
    ? {
            requiredFilter: {
                groupId: props.event.group.id,
            } }
    : {});

async function fetchInvitationCount() {
    if (!props.event.group) {
        invitationsCount.value = 0;
        return;
    }

    try {
        invitationsCount.value = await countAll(invitationsFetcher);
    } catch (e) {
        reportBrowserException('browser.components.event_overview', e);
        console.error(e);
        invitationsCount.value = 0;
    }
}

fetchInvitationCount().catch(reportCaughtException('browser.components.event_overview'));

useRegistrationInvitationEventListener('updated', async (value) => {
    if (!props.event.group) {
        return;
    }

    // update the invitation count if invitations for this groups changed
    // do not fetch again if the change originated in the invitations table (prevent double fetch)
    if (value.origin !== 'invitations-table' && value.groupIds.has(props.event.group.id)) {
        fetchInvitationCount().catch(reportCaughtException('browser.components.event_overview'));
    }
});

useGlobalEventListener('event-deleted', async (event: Event) => {
    if (event.id === props.event.id) {
        await pop({ force: true });
    }
});
</script>

<style lang="scss">
.event-overview {
    .description {
        margin-bottom: 20px;
    }
}
</style>
