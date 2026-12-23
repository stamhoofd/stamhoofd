<template>
    <section class="st-view" data-testid="members-start-view">
        <STNavigationBar :title="$t('%2g')" />
        <main>
            <h1>
                {{ $t('%2g') }}
            </h1>

            <p>{{ $t('%7') }}</p>

            <p v-if="members.length === 0 && !isAcceptingNewMembers" class="info-box icon lock">
                {{ $t('%1Hb') }}
            </p>

            <p v-if="members.length === 0 && isAcceptingNewMembers" class="style-button-bar">
                <button class="button primary" type="button" data-testid="register-member-button" @click="registerMembers">
                    <span class="icon edit" />
                    <span>{{ $t('%XS') }}</span>
                </button>

                <a v-if="documentationUrl" :href="documentationUrl.toString()" target="_blank" class="button text selected">
                    <span class="icon book" />
                    <span>{{ $t('%XT') }}</span>
                </a>
            </p>
            <p v-else-if="documentationUrl" class="style-button-bar">
                <a :href="documentationUrl.toString()" target="_blank" class="button text selected">
                    <span class="icon book" />
                    <span>{{ $t('%XT') }}</span>
                </a>
            </p>

            <QuickActionsBox :quick-actions="quickActions" :max-actions-to-show="5" />

            <div v-if="members.length > 0" class="container">
                <hr>
                <h2>
                    {{ $t('%1EH') }}
                </h2>

                <STList class="illustration-list">
                    <STListItem v-for="member of members" :key="member.id" class="right-stack" :selectable="true" data-testid="open-member-button" @click="$navigate(Routes.ViewMember, {properties: {member}})">
                        <template #left>
                            <MemberThumbnail :member="member" :badge="getRegistrationsForMember(member).length === 0 ? { icon: 'canceled' } : null" />
                        </template>

                        <h3 class="style-title-list">
                            {{ member.patchedMember.name }}
                        </h3>
                        <p v-if="member.patchedMember.details.birthDayFormatted" class="style-description-small">
                            {{ member.patchedMember.details.birthDayFormatted }}
                        </p>

                        <p v-if="getRegistrationsForMember(member).length" class="style-description-small">
                            {{ $t('%XU', {groups: Formatter.joinLast(getRegistrationsForMember(member).map(r => r.group.settings.name.toString()), ', ', ' ' + $t('%M1') + ' ')}) }}
                        </p>
                        <p v-else class="style-description-small">
                            {{ $t('%XV', {member: member.patchedMember.firstName}) }}
                        </p>

                        <template #right>
                            <span v-if="user && member.id === user.memberId" v-color="member" class="style-tag">{{ $t('%XP') }}</span>
                            <span class="icon gray arrow-right-small" />
                        </template>
                    </STListItem>
                </STList>

                <footer class="style-button-bar">
                    <button class="button text" type="button" @click="addNewMember">
                        <span class="icon add" />
                        <span>{{ $t('%XW') }}</span>
                    </button>
                </footer>
            </div>

            <div v-if="members.length > 0" class="container">
                <hr>
                <h2>
                    {{ $t('%16X') }}
                </h2>

                <STList class="illustration-list">
                    <STListItem class="left-center" :selectable="true" data-testid="register-member-button" @click="registerMembers">
                        <template #left>
                            <img src="@stamhoofd/assets/images/illustrations/edit-data.svg" class="style-illustration-img">
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%XX') }}
                        </h3>
                        <p class="style-description-small">
                            {{ $t('%XY') }}
                        </p>

                        <template #right>
                            <span class="icon gray arrow-right-small" />
                        </template>
                    </STListItem>

                    <STListItem class="left-center" :selectable="true" data-testid="check-data-button" @click="checkData">
                        <template #left>
                            <img src="@stamhoofd/assets/images/illustrations/magnifier.svg" class="style-illustration-img">
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%uC') }}
                        </h3>
                        <p class="style-description-small">
                            {{ $t('%XZ') }}
                        </p>

                        <template #right>
                            <span class="icon gray arrow-right-small" />
                        </template>
                    </STListItem>

                    <STListItem class="left-center" :selectable="true" data-testid="payments-button" @click="$navigate(Routes.Payments)">
                        <template #left>
                            <img src="@stamhoofd/assets/images/illustrations/creditcards.svg" class="style-illustration-img">
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%Xa') }}
                        </h3>
                        <p class="style-description-small">
                            {{ $t('%Xb') }}
                        </p>

                        <template #right>
                            <span class="icon gray arrow-right-small" />
                        </template>
                    </STListItem>
                </STList>
            </div>

            <div v-if="documents.length > 0" class="container">
                <hr>
                <h2>
                    {{ $t('%tw') }}
                </h2>
                <STList>
                    <STListItem v-for="document of documents" :key="document.id" class="left-center hover-box member-registration-block" :selectable="true" @click="onDownloadDocument(document)">
                        <template #left>
                            <span class="icon file-pdf red" />
                        </template>
                        <h3 class="style-title-list">
                            {{ document.data.name }}
                        </h3>
                        <p class="style-description-small">
                            {{ document.data.description }}
                        </p>
                        <span v-if="document.status === 'MissingData'" class="style-tag error">{{ $t('%Ni') }}</span>

                        <template #right>
                            <LoadingButton :loading="isDocumentDownloading(document)">
                                <span class="icon download gray" />
                            </LoadingButton>
                        </template>
                    </STListItem>
                </STList>
            </div>
        </main>
    </section>
</template>

<script setup lang="ts">
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { defineRoute, useNavigate } from '@stamhoofd/browser-navigation';
import { buildTranslatedUrl, getUrls } from '@stamhoofd/components/containers/TranslatedUrl.ts';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext';
import { useUser } from '@stamhoofd/components/hooks/useUser';
import { useChooseGroupForMember } from '@stamhoofd/components/members/checkout/useCheckoutRegisterItem.ts';
import MemberThumbnail from '@stamhoofd/components/thumbnails/MemberThumbnail.vue';
import { useAddMember } from '@stamhoofd/components/members/hooks/useAddMember.ts';
import { judicialRecordDeliveryFlowFirstStep } from '@stamhoofd/components/judicial-record/judicialRecordDeliveryFlow.ts';
import { Toast, ToastButton } from '@stamhoofd/frontend-notifications/Toast';
import QuickActionsBox from '@stamhoofd/components/quick-actions/QuickActionsBox.vue';
import { useRegistrationQuickActions } from '@stamhoofd/components/quick-actions/hooks/useRegistrationQuickActions.ts';
import { downloadDocument } from '@stamhoofd/document-helper';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import { useMemberManager } from '@stamhoofd/frontend-application/MemberManager';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import type { Document, PlatformMember } from '@stamhoofd/structures';
import { DocumentStatus, GroupType, TranslatedString } from '@stamhoofd/structures';
import { Formatter, Sorter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, onMounted, ref } from 'vue';

enum Routes {
    RegisterMembers = 'registerMembers',
    CheckData = 'checkData',
    ViewMember = 'viewMember',
    Payments = 'payments',
    JudicialRecord = 'judicialRecord',
}

const auth = useAuth();

defineRoute({
    name: Routes.RegisterMembers,
    ...getUrls(buildTranslatedUrl({ nl: 'inschrijven', fr: 's-inscrire', en: 'register' })),
    component: async () => (await import('../members/RegisterMembersView.vue')).default as any,
    present: 'popup',
});

defineRoute({
    name: Routes.CheckData,
    ...getUrls(buildTranslatedUrl({ nl: 'gegevens', fr: 'donnees', en: 'check-data' })),
    component: async () => (await import('../members/CheckDataView.vue')).default as any,
    present: 'popup',
});

defineRoute({
    name: Routes.Payments,
    ...getUrls(buildTranslatedUrl({ nl: 'betalingen', fr: 'paiements', en: 'payments' })),
    component: async () => (await import('./payments/MemberPayableBalanceView.vue')).default as any,
    present: 'popup',
});

defineRoute({
    name: Routes.ViewMember,
    ...getUrls(buildTranslatedUrl({ nl: 'leden/@id', fr: 'membres/@id', en: 'members/@id' })),
    component: async () => (await import('../members/MemberView.vue')).default as any,
    present: 'popup',
    params: {
        id: String,
    },
    paramsToProps: async (params) => {
        const member = members.value.find(m => m.id === params.id);
        if (member) {
            return {
                member,
            };
        }
        Toast.error($t('%EO')).show();
        throw new Error('member not found');
    },

    propsToParams(props) {
        return {
            params: {
                id: props.member.id,
            },
        };
    },
});

/**
 * The delivery flow has a url of its own, so a button in an e-mail opens the portal straight on the
 * first step of it. Which view that is, what number it carries and how it reaches the next step are
 * not this route's business: it asks the flow for its first step and mounts what it gets.
 */
defineRoute({
    name: Routes.JudicialRecord,
    ...getUrls(buildTranslatedUrl({ nl: 'strafregister/@id', fr: 'casier-judiciaire/@id', en: 'judicial-record/@id' })),
    component: async () => (await judicialRecordDeliveryFlowFirstStep.component()).default as any,
    show: true,
    params: {
        id: String,
    },
    paramsToProps: async (params) => {
        const member = members.value.find(m => m.id === params.id);
        if (!member) {
            Toast.error($t('%EO')).show();
            throw new Error('member not found');
        }

        return judicialRecordDeliveryFlowFirstStep.props({
            member,

            // The steps were pushed onto this tab's stack, so leaving the flow is coming back here
            dismissHandler: async (navigate) => {
                if (navigate.navigationController) {
                    await navigate.navigationController.popToRoot({ force: true });
                    return;
                }
                await navigate.pop({ force: true });
            },
        });
    },
    propsToParams(props) {
        return {
            params: {
                id: props.member.id,
            },
        };
    },
});

const $navigate = useNavigate();
const memberManager = useMemberManager();
const user = useUser();
const quickActions = useRegistrationQuickActions();
const context = useContext();
const requestOwner = useRequestOwner();

const documents = computed(() => memberManager.family.documents);
const members = computed(() => memberManager.family.members);
const isAcceptingNewMembers = computed(() => memberManager.isAcceptingNewMembers);
const chooseGroupForMember = useChooseGroupForMember();
const addMember = useAddMember();
const documentationUrl = STAMHOOFD.userMode === 'platform' ? TranslatedString.create(STAMHOOFD.memberDocumentationPage ?? LocalizedDomains.getDocs('mijn-account')) : undefined;
const EXPLAIN_KEY = 'did-explain-member-dashboard-difference';

onMounted(async () => {
    if (STAMHOOFD.userMode === 'organization' && auth.hasSomeAccess()) {
        const v = await Storage.keyValue.getItem(EXPLAIN_KEY);

        if (!v) {
            Toast.info(
                $t('%1e9'),
            )
                .setIcon('sync')
                .setHide(null)
                .setButton(
                    new ToastButton(
                        $t('%1eP'), () => {
                            Storage.keyValue.setItem(EXPLAIN_KEY, '1').catch(reportCaughtException('browser.registration.start_view'));
                        },
                    ),
                )
                .setForceButtonClick()
                .show();
        }
    }
});

async function registerMembers() {
    await $navigate(Routes.RegisterMembers);
}

async function checkData() {
    await $navigate(Routes.CheckData);
}

function getRegistrationsForMember(member: PlatformMember) {
    return member.filterRegistrations({ currentPeriod: true, includeFuture: false, types: [GroupType.Membership, GroupType.WaitingList] }).sort((a, b) =>
        Sorter.stack(
            Sorter.byDateValue(b.registeredAt ?? b.createdAt, a.registeredAt ?? a.createdAt),
        ),
    );
}

async function addNewMember() {
    await addMember(memberManager.family, {
        displayOptions: { action: 'present', modalDisplayStyle: 'popup' },
        async finishHandler(member, navigate) {
            await chooseGroupForMember({
                member,
                displayOptions: { action: 'show', replace: 100, force: true },
                customNavigate: navigate,
            });
        },
    });
}

const downloadingDocuments = ref([] as Document[]) as Ref<Document[]>;

async function onDownloadDocument(document: Document) {
    if (isDocumentDownloading(document)) {
        return;
    }
    if (document.status === DocumentStatus.MissingData) {
        const member = members.value.find(m => m.id === document.memberId);
        new Toast($t('%Xc', { name: member?.member.firstName ?? $t('%15V') }), 'error red').setHide(20000).show();
        return;
    }
    downloadingDocuments.value.push(document);
    try {
        await downloadDocument(context.value, document, requestOwner);
    } catch (e) {
        reportBrowserException('browser.registration.start_view', e);
        console.error(e);
    }
    downloadingDocuments.value = downloadingDocuments.value.filter(d => d.id !== document.id);
}

function isDocumentDownloading(document: Document) {
    return !!downloadingDocuments.value.find(d => d.id === document.id);
}
</script>
