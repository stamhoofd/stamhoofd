<template>
    <div class="st-view">
        <ViewNavigationBar :title="title" :actions="actions">
            <template #right>
                <button v-if="showBackForward" v-tooltip="$t('%Gk')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" @click="goBack" />
                <button v-if="showBackForward" v-tooltip="$t('%Gl')" type="button" class="button icon arrow-down" :disabled="!hasNext" @click="goForward" />
            </template>
        </ViewNavigationBar>

        <main>
            <aside v-copyable class="style-title-prefix style-copyable">
                {{ organization.uri }}
            </aside>
            <h1 v-copyable class="style-navigation-title style-copyable">
                {{ title }}
            </h1>

            <p v-if="!organization.active" class="error-box">
                {{ $t('%Gm') }}
            </p>

            <!-- Only platform administrators with full access receive these dates -->
            <template v-if="auth.hasPlatformFullAccess()">
                <p v-if="organization.anonymizedAt" class="info-box">
                    {{ $t('%aCf', { date: Formatter.date(organization.anonymizedAt, true) }) }}
                </p>
                <template v-else-if="!organization.active && STAMHOOFD.userMode === 'organization'">
                    <p v-if="organization.anonymizeAfter" class="warning-box" data-testid="anonymization-planned">
                        {{ $t('%aDl', { date: Formatter.date(organization.anonymizeAfter, true) }) }}
                        <template v-if="!automaticDeletionsEnabled">
                            {{ $t('%aAR') }}
                        </template>
                    </p>
                    <p v-else class="warning-box" data-testid="anonymization-not-planned">
                        {{ $t('%aCG') }}
                    </p>
                </template>
            </template>

            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem v-if="!$isPlatform" icon="calendar" :label="$t('%6t')" :value="formatDate(organization.createdAt, true)" />
                <STDefinitionListItem icon="location" :label="$t('%Cn')" :value="organization.address.toString()" copyable />
                <STDefinitionListItem v-if="organization.website" icon="earth" :label="$t('%G')" :value="organization.website" :href="organization.website" arrow="external" />
                <STDefinitionListItem icon="category" :label="$t('%3G')" :value="tagStringList" :placeholder="$t('%1FW')" :selectable="hasWrite" @click="editOrganization" />
                <STDefinitionListItem icon="group" :label="$t('%ZgB')">
                    <MemberCountSpan :filter="memberCountFilter" />
                </STDefinitionListItem>
                <STDefinitionListItem v-if="!$isPlatform && organization.privateMeta" icon="link" :label="$t('%1z')" :value="organization.privateMeta.acquisitionTypes?.join(', ')" :placeholder="$t('%Gr')" />
            </STDefinitionList>

            <template v-if="organization.meta.companies.length">
                <STSeparator />
                <STTitle :level="2">
                    {{ $t('%1Ke') }}
                </STTitle>
                <template v-for="(company, index) of organization.meta.companies" :key="company.id">
                    <STSeparator v-if="index > 0" />
                    <STDefinitionList>
                        <STDefinitionListItem :label="$t('%1JI')" :value="company.name" :description="!company.VATNumber && !company.companyNumber ? $t('%1CH') : null" copyable />
                        <STDefinitionListItem v-if="company.VATNumber" :label="$t('%1CK')" :value="Formatter.VATNumber(company.VATNumber)" :description="$t('%gM')" copyable />
                        <STDefinitionListItem v-else :label="$t('%wa')" :value="company.companyNumber" copyable />
                        <STDefinitionListItem :label="$t('%Cn')" :value="company.address?.toString()" copyable />
                        <STDefinitionListItem :label="$t('%ZcV')" :value="company.customPeppolEndpointId?.getShortLabel()" copyable />
                    </STDefinitionList>
                </template>
            </template>

            <hr>
            <h2>{{ $t('%6u') }}</h2>

            <STList class="illustration-list">
                <STListItem v-if="!$isPlatform" :selectable="true" class="left-center right-stack" @click="navigate(Routes.Invoices)">
                    <template #left>
                        <img src="~@stamhoofd/assets/images/illustrations/transfer.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%1Mm') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%1Pk') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem :selectable="true" class="left-center right-stack" @click="navigate(Routes.Admins)">
                    <template #left>
                        <img src="~@stamhoofd/assets/images/illustrations/admin.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%K5') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%ZZa') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem :selectable="true" class="left-center right-stack" element-name="a" :href="getOrganizationDashboardUrl(organization) + '/instellingen'" :target="$isMobile ? undefined : '_blank'">
                    <template #left>
                        <img src="~@stamhoofd/assets/images/illustrations/edit-data.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%xU') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%3F') }}
                    </p>
                    <template #right>
                        <span class="icon external gray" />
                    </template>
                </STListItem>

                <STListItem :selectable="true" class="left-center right-stack" element-name="a" :href="getOrganizationDashboardUrl(organization) + '/leden'" :target="$isMobile ? undefined : '_blank'">
                    <template #left>
                        <img src="~@stamhoofd/assets/images/illustrations/group.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%1EH') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%32') }}
                    </p>
                    <template #right>
                        <span class="icon external gray" />
                    </template>
                </STListItem>

                <STListItem :selectable="true" class="left-center right-stack" element-name="a" :href="getOrganizationDashboardUrl(organization)" :target="$isMobile ? undefined : '_blank'">
                    <template #left>
                        <img src="~@stamhoofd/assets/images/illustrations/laptop-key.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%6v') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('%3B') }}
                    </p>
                    <template #right>
                        <span class="icon external gray" />
                    </template>
                </STListItem>
            </STList>

            <ViewOrganizationRecordCategoriesBox :organization="organization" />

            <div v-if="setupSteps.steps.size" class="container">
                <hr>
                <h2>{{ $t('%6Z') }}</h2>
                <SetupStepRows :steps="setupSteps" list-type="review" />
            </div>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType, Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { ComponentWithProperties, defineRoutes, useNavigate, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { CenteredMessage, CenteredMessageButton } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import MemberCountSpan from '@stamhoofd/components/members/components/MemberCountSpan.vue';
import SetupStepRows from '@stamhoofd/components/setupSteps/SetupStepRows.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useBackForward } from '@stamhoofd/components/hooks/useBackForward.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { getOrganizationDashboardUrl } from '@stamhoofd/components/organizations/getOrganizationDashboardUrl.ts';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { Organization } from '@stamhoofd/structures';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import type { SecondaryViewAction } from '@stamhoofd/components/navigation/viewActions.ts';
import ViewNavigationBar from '@stamhoofd/components/navigation/ViewNavigationBar.vue';

import ViewOrganizationRecordCategoriesBox from './components/ViewOrganizationRecordCategoriesBox.vue';
import { useWrapOrganization } from '../../useWrapOrganization';

const props = defineProps<{
    organization: Organization;
    getNext: (current: Organization) => Organization | null;
    getPrevious: (current: Organization) => Organization | null;
}>();
const navigate = useNavigate();

enum Routes {
    Invoices = 'invoices',
    Admins = 'beheerders',
}

const wrapOrganizationContext = useWrapOrganization();

defineRoutes([
    {
        url: Routes.Invoices,
        component: async () => (await import('./OrganizationPackagesView.vue')).default,
        defaultProperties() {
            return {
                organization: props.organization,
            };
        },
    },
    {
        url: Routes.Admins,
        component: async () => {
            const AdminsView = (await import('@stamhoofd/components/admins/AdminsView.vue')).default;
            return await wrapOrganizationContext(props.organization, new ComponentWithProperties(AdminsView, {}));
        },
        present: 'popup',
    },
]);

const isPlatform = STAMHOOFD.userMode === 'platform';

const context = useContext();
const owner = useRequestOwner();
const pop = usePop();
const platform = usePlatform();
const present = usePresent();
const { goBack, goForward, hasNext, hasPrevious, showBackForward } = useBackForward('organization', props);

const memberCountFilter: StamhoofdFilter = {
    registrations: {
        $elemMatch: {
            organizationId: props.organization.id,
            periodId: isPlatform ? platform.value.period.id : props.organization.period.period.id,
        },
    },
};

const title = computed(() => {
    return props.organization.name;
});

const tagStringList = computed(() => {
    return props.organization.meta.tags.map(id => platform.value.config.tags.find(t => t.id === id)?.name ?? $t('%15v')).join(', ');
});

const setupSteps = computed(() => props.organization.period.setupSteps);
const auth = useAuth();

const deleting = ref(false);
const automaticDeletionsEnabled = computed(() => platform.value.config.featureFlags.includes('automatic-deletions'));
const hasWrite = computed(() => auth.getPermissionsForOrganization(props.organization)?.hasFullAccess() ?? false);

async function editOrganization() {
    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./EditOrganizationView.vue'), {
                organization: props.organization,
                isNew: false,
                saveHandler: async (patch: AutoEncoderPatchType<Organization>) => {
                    const response = await context.value.getAuthenticatedServerForOrganization(props.organization.id).request({
                        method: 'PATCH',
                        path: '/organization',
                        body: patch,
                        shouldRetry: false,
                        owner,
                        decoder: Organization as Decoder<Organization>,
                    });

                    props.organization.deepSet(response.data);
                },
            }),
        ],
    });
}

const actions = computed<SecondaryViewAction[]>(() => [
    { name: $t('%f9'), placement: 'icon', icon: 'edit', enabled: hasWrite.value, action: editOrganization },
    { name: $t('%CJ'), icon: 'trash', destructive: true, enabled: auth.hasPlatformFullAccess() && props.organization.id !== platform.value.membershipOrganizationId, loading: deleting.value, action: deleteMe },
]);

async function deleteMe() {
    if (deleting.value) {
        return;
    }
    deleting.value = true;

    if (!await CenteredMessage.confirm({
        title: $t('%Zn2', { name: props.organization.name }),
        confirmText: $t('%55'),
        description: $t('%vT'),
        availabilityDelay: 2_000,
    })) {
        deleting.value = false;
        return;
    }

    // Wait 3 seconds
    await new Promise(resolve => setTimeout(resolve, 3000));

    // Second confirmation window

    if (!await CenteredMessage.confirm({
        title: $t('%ZnC', { name: props.organization.name }),
        confirmText: $t('%55'),
        description: $t('%vT'),
        availabilityDelay: 2_000,
    })) {
        deleting.value = false;
        return;
    }

    // Wait 3 seconds
    await new Promise(resolve => setTimeout(resolve, 3000));

    if (!await CenteredMessage.confirm({
        title: $t('%ZmI', { name: props.organization.name }),
        confirmText: $t('%55'),
        description: $t('%vT'),
        availabilityDelay: 2_000,
    })) {
        deleting.value = false;
        return;
    }

    // Verwijderen

    const patch: PatchableArrayAutoEncoder<Organization> = new PatchableArray();
    patch.addDelete(props.organization.id);

    try {
        await context.value.authenticatedServer.request({
            method: 'PATCH',
            path: '/admin/organizations',
            body: patch,
            shouldRetry: false,
            owner,
        });

        // Updates the number of organizations per tag in the menu
        context.value.fetchPlatform().catch(reportCaughtException('browser.admin.reload_platform'));
        GlobalEventBus.sendEvent('organizations-deleted', [props.organization]).catch(reportCaughtException('browser.application.event_listener'));
        Toast.success($t('%1LO')).show();
        await pop({ force: true });
    } catch (e) {
        if ((isSimpleError(e) || isSimpleErrors(e)) && e.hasCode('organization_has_financial_records')) {
            suggestDeactivation(e.getHuman());
        } else {
            Toast.fromError(e).show();
        }
    }

    deleting.value = false;
}

function suggestDeactivation(description: string) {
    const canDeactivate = props.organization.active;
    const message = new CenteredMessage(
        $t('%Zkr'),
        canDeactivate ? description + ' ' + $t('%ZkR') : description,
        'error',
    );

    if (canDeactivate) {
        message.addButton(new CenteredMessageButton($t('%Zkx'), {
            action: deactivate,
        }));
    }

    message.addCloseButton().show();
}

async function deactivate() {
    const patch = Organization.patch({ id: props.organization.id, active: false });
    const response = await context.value.getAuthenticatedServerForOrganization(props.organization.id).request({
        method: 'PATCH',
        path: '/organization',
        body: patch,
        shouldRetry: false,
        owner,
        decoder: Organization as Decoder<Organization>,
    });

    props.organization.deepSet(response.data);
    Toast.success($t('%ZkS')).show();
}

</script>
