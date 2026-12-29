<template>
    <ExternalOrganizationContainer :organization-id="event.organizationId" @update="setOrganization">
        <div class="st-view event-view" :data-testid="'event-view-'+event.id">
            <STNavigationBar :title="title" />

            <main>
                <ImageComponent v-if="event.meta.coverPhoto" :image="event.meta.coverPhoto" :auto-height="true" class="style-cover-photo" />

                <p class="style-title-prefix">
                    {{ levelPrefix }}
                </p>
                <h1 class="larger">
                    {{ title }}
                </h1>

                <div v-if="event.meta.description.html" class="description style-wysiwyg gray large" v-rich-text-html="event.meta.description.html" />

                <p v-if="differentOrganization" class="info-box icon basket">
                    {{ $t('%XD') }}
                </p>

                <EventInfoTable :event="event" :family="memberManager.family" :hide-group-status="hideGroupStatus">
                    <WhoIsComingItem v-if="attendance.data" :attendance="attendance.data" />
                    <!-- The longest label: without it, all the values move when it is loaded -->
                    <STDefinitionListItem v-else-if="attendance.isLoading" icon="check-list-filled" :label="$t('Aanwezigheden')" :placeholder="$t('Laden...')" />
                </EventInfoTable>

                <AttendanceAnswerBox :attendance="attendance" :can-register="canRegister" />

                <template v-if="!$isMobile && canRegister">
                    <hr>
                    <p class="style-button-bar right-align">
                        <button class="button primary" type="button" :disabled="!!differentOrganization" @click="openGroup">
                            <span>{{ $t('%XE') }}</span>
                            <span class="icon arrow-right" />
                        </button>
                    </p>
                </template>

                <template v-if="!$isMobile && webshop && webshopOrganization && !webshop.isClosed()">
                    <hr>
                    <p class="style-button-bar right-align">
                        <a class="button primary" :href="'https://' + webshop.getUrl(webshopOrganization)" target="_blank">
                            <span v-if="webshop.hasTickets" class="icon ticket" />
                            <span v-if="webshop.hasTickets">{{ $t('%1AU') }}</span>
                            <template v-else>
                                <span>{{ $t('%1AV') }}</span>
                                <span class="icon arrow-right" />
                            </template>
                        </a>
                    </p>
                </template>
            </main>

            <STToolbar v-if="$isMobile && canRegister">
                <template #right>
                    <button class="button primary" type="button" :disabled="!!differentOrganization" @click="openGroup">
                        <span>{{ $t('%XE') }}</span>
                        <span class="icon arrow-right" />
                    </button>
                </template>
            </STToolbar>

            <STToolbar v-if="$isMobile && webshop && webshopOrganization && !webshop.isClosed()">
                <template #right>
                    <a class="button primary" :href="'https://' + webshop.getUrl(webshopOrganization)" target="_blank">
                        <span v-if="webshop.hasTickets" class="icon ticket" />
                        <span v-if="webshop.hasTickets">{{ $t('%1AU') }}</span>
                        <template v-else>
                            <span>{{ $t('%1AV') }}</span>
                            <span class="icon arrow-right" />
                        </template>
                    </a>
                </template>
            </STToolbar>
        </div>
    </ExternalOrganizationContainer>
</template>

<script setup lang="ts">
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import { RichTextHtmlDirective as vRichTextHtml } from '#directives/RichTextHtmlDirective.ts';
import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import ExternalOrganizationContainer from '#containers/ExternalOrganizationContainer.vue';
import EventInfoTable from '#events/components/EventInfoTable.vue';
import { useExternalOrganization } from '#groups/hooks/useExternalOrganization.ts';
import { useContext } from '#hooks/useContext.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useChooseFamilyMembersForGroup } from '#members/checkout/useCheckoutRegisterItem.ts';
import ImageComponent from '#views/ImageComponent.vue';
import AttendanceAnswerBox from '../attendance/AttendanceAnswerBox.vue';
import { useMemberEventAttendance } from '../attendance/useMemberEventAttendance.ts';
import WhoIsComingItem from '../attendance/WhoIsComingItem.vue';
import type { Decoder } from '@stamhoofd/common-encoding';
import { useMemberManager } from '@stamhoofd/frontend-application/MemberManager';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { Event, Organization, WebshopPreview } from '@stamhoofd/structures';
import { BooleanStatus, Webshop } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, onMounted, ref } from 'vue';

const props = defineProps<{
    event: Event;
}>();

const platform = usePlatform();
const title = computed(() => props.event.name);
const memberManager = useMemberManager();
const attendance = useMemberEventAttendance(props.event, {
    // The details of the member have the same choice
    onVisibilityChanged(memberId, value) {
        const member = memberManager.family.members.find(m => m.id === memberId);
        if (member) {
            member.member.details.showInAttendances = BooleanStatus.create({ value });
        }
    },
});
const groupOrganization = ref<Organization | null>(null) as Ref<Organization | null>;
const differentOrganization = computed(() => props.event.group && !memberManager.family.checkout.cart.isEmpty && memberManager.family.checkout.singleOrganization?.id !== props.event.group.organizationId);
const loadedWebshop = ref<Webshop | WebshopPreview | null>(null);
const context = useContext();
let didLoadWebshop = false;
const loadingWebshop = ref(false);
const owner = useRequestOwner();
const { loading: loadingWebshopOrganization, externalOrganization: loadedWebshopOrganization } = useExternalOrganization(computed(() => {
    const id = loadedWebshop.value?.organizationId ?? null;
    if (id === props.event.organizationId) {
        // We are gonna load it anyway, don't load it again
        return null;
    }
    return id;
}), groupOrganization);
const organization = useOrganization();

const webshopOrganization = computed(() => {
    if (!loadedWebshop.value) {
        return null;
    }
    if (groupOrganization.value && groupOrganization.value.id === loadedWebshop.value.organizationId) {
        return groupOrganization.value;
    }

    if (organization.value && organization.value.id === loadedWebshop.value.organizationId) {
        return organization.value;
    }

    return loadedWebshopOrganization.value;
});

const canRegister = computed(() => {
    const group = props.event.group;

    if (!group) {
        return false;
    }

    if (!group.closed) {
        return true;
    }

    // in case the group is closed but some member is invited
    for (const member of memberManager.family.members) {
        const canRegister = member.member.registrationInvitations.some((invitation) => {
            if (invitation.group.id !== group.id) {
                return false;
            }

            const org = memberManager.family.getOrganization(invitation.organizationId);
            if (!org) {
                return false;
            }

            // extra check if can register (prevent showing the button if the member cannot register next)
            return member.canRegister(group, org);
        });

        if (canRegister) {
            return true;
        }
    }

    return false;
});

const hideGroupStatus = computed(() => {
    if (canRegister.value) {
        // do not show the group status if the group is closed but a member can register (for example if the member is invited)
        return props.event.group !== null && props.event.group.closed;
    }

    return false;
});

function setOrganization(o: Organization) {
    groupOrganization.value = o as any;

    // Delay loading webshop, because we can often find the webshop inside the organization
    loadWebshop().catch(reportCaughtException('browser.components.event_view'));
}

onMounted(() => {
    if (!props.event.organizationId) {
        // Load webshop, as we won't loado the group organization
        loadWebshop().catch(reportCaughtException('browser.components.event_view'));
    }
});

const webshop = computed(() => {
    if (!props.event.webshopId) {
        return null;
    }
    return loadedWebshop.value;
});

async function loadWebshop() {
    if (!props.event.webshopId) {
        return;
    }
    if (didLoadWebshop) {
        return;
    }
    // @ts-ignore
    const loaded = groupOrganization.value?.webshops.find(w => w.id === props.event.webshopId) ?? null;
    if (loaded) {
        loadedWebshop.value = loaded;
        return;
    }
    didLoadWebshop = true;
    loadingWebshop.value = true;

    // Fetch webshop by id
    try {
        const response = await context.value.getAuthenticatedServerForOrganization(props.event.organizationId).request({
            method: 'GET',
            path: '/webshop/' + props.event.webshopId,
            decoder: Webshop as Decoder<Webshop>,
            shouldRetry: true,
            owner,
        });
        loadedWebshop.value = response.data;
    } catch (e) {
        reportBrowserException('browser.components.event_view', e);
        console.error('Failed to load webshop', e);
    }
    loadingWebshop.value = false;
}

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
        // Name of the organization
        prefixes.push(groupOrganization.value?.name ?? props.event.organizationId);
    }

    return Formatter.joinLast(prefixes, ', ', ' ' + $t('%M1') + ' ');
});

const chooseFamilyMembersForGroup = useChooseFamilyMembersForGroup();

async function openGroup() {
    if (!props.event.group) {
        return;
    }

    await chooseFamilyMembersForGroup({
        group: props.event.group,
        family: memberManager.family,
        displayOptions: {
            action: 'present',
            modalDisplayStyle: 'popup',
        },
    });
}

</script>

<style lang="scss">
.event-view {
    .description {
        margin-bottom: 20px;
    }
}
</style>
