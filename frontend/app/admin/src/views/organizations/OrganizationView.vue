<template>
    <div class="st-view">
        <STNavigationBar :title="title">
            <template #right>
                <button v-if="hasWrite" v-tooltip="$t(`%Go`)" class="button icon edit" type="button" @click="editOrganization" />
                <button v-if="hasPrevious || hasNext" v-tooltip="$t('%Gk')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" @click="goBack" />
                <button v-if="hasNext || hasPrevious" v-tooltip="$t('%Gl')" type="button" class="button icon arrow-down" :disabled="!hasNext" @click="goForward" />
            </template>
        </STNavigationBar>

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
                    {{ $t('De gegevens van deze vereniging zijn geanonimiseerd op {date}.', { date: Formatter.date(organization.anonymizedAt, true) }) }}
                </p>
                <template v-else-if="!organization.active && STAMHOOFD.userMode === 'organization'">
                    <p v-if="organization.anonymizeAfter" class="warning-box" data-testid="anonymization-planned">
                        {{ $t('De gegevens van deze vereniging worden definitief verwijderd vanaf {date}.', { date: Formatter.date(organization.anonymizeAfter, true) }) }}
                        <template v-if="!automaticDeletionsEnabled">
                            {{ $t('De automatische verwijderingen zijn nog niet ingeschakeld: tot dan wordt dit enkel gelogd.') }}
                        </template>
                    </p>
                    <p v-else class="warning-box" data-testid="anonymization-not-planned">
                        {{ $t('De gegevens van deze vereniging blijven bewaard. Stel een anonimisatiedatum in om een anonimisatie in te plannen.') }}
                    </p>
                </template>
            </template>

            <STList class="info">
                <STListItem>
                    <h3 class="style-definition-label">
                        {{ $t('%Cn') }}
                    </h3>
                    <p v-copyable class="style-definition-text style-copyable">
                        {{ organization.address }}
                    </p>
                </STListItem>

                <STListItem v-for="company of organization.meta.companies" :key="company.id">
                    <h3 class="style-definition-label">
                        {{ $t('%1Ke') }}
                    </h3>
                    <p v-copyable class="style-definition-text style-copyable">
                        {{ company.name }}
                    </p>
                    <p v-if="company.VATNumber" v-copyable class="style-description-small style-copyable">
                        {{ company.VATNumber }} {{ $t('%Gn') }}
                    </p>
                    <p v-else-if="company.companyNumber" v-copyable class="style-description-small style-copyable">
                        {{ company.companyNumber }}
                    </p>
                    <p v-else class="style-description-small">
                        {{ $t('%1CH') }}
                    </p>

                    <p v-if="company.address" v-copyable class="style-description-small style-copyable">
                        {{ company.address }}
                    </p>

                    <p v-if="company.customPeppolEndpointId" v-copyable class="style-description-small style-copyable">
                        {{ company.customPeppolEndpointId.getShortLabel() }}
                    </p>
                </STListItem>

                <STListItem v-if="organization.website" element-name="a" :href="organization.website" :selectable="true" target="_blank">
                    <h3 class="style-definition-label">
                        {{ $t('%G') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ organization.website }}
                    </p>

                    <template #right>
                        <button class="button icon external" type="button" />
                    </template>
                </STListItem>

                <STListItem v-if="!$isPlatform">
                    <h3 class="style-definition-label">
                        {{ $t('%6t') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ formatDate(organization.createdAt) }}
                    </p>
                </STListItem>

                <STListItem v-if="!$isPlatform && organization.privateMeta">
                    <h3 class="style-definition-label">
                        {{ $t('%1z') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ organization.privateMeta?.acquisitionTypes?.length ? organization.privateMeta.acquisitionTypes.join(', ') : $t('%Gr') }}
                    </p>
                </STListItem>

                <STListItem :selectable="hasWrite" @click="hasWrite ? editOrganization() : undefined">
                    <h3 class="style-definition-label">
                        {{ $t('%3G') }}
                    </h3>
                    <p class="style-definition-text" :class="{placeholder: tagStringList.length === 0}">
                        {{ tagStringList || 'Geen' }}
                    </p>

                    <template #right>
                        <span v-if="hasWrite" class="icon edit gray" />
                    </template>
                </STListItem>

                <STListItem>
                    <h3 class="style-definition-label">
                        {{ $t('%ZgB') }}
                    </h3>
                    <p v-copyable class="style-definition-text">
                        <MemberCountSpan
                            :filter="memberCountFilter"
                        />
                    </p>
                </STListItem>
            </STList>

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

                <STListItem :selectable="true" class="left-center right-stack" element-name="a" :href="'/' + appToUri('dashboard') + '/' + organization.uri + '/instellingen'" :target="$isMobile ? undefined : '_blank'">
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

                <STListItem :selectable="true" class="left-center right-stack" element-name="a" :href="'/' + appToUri('dashboard') + '/' + organization.uri + '/leden'" :target="$isMobile ? undefined : '_blank'">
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

                <STListItem :selectable="true" class="left-center right-stack" element-name="a" :href="'/' + appToUri('dashboard') + '/' + organization.uri" :target="$isMobile ? undefined : '_blank'">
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

            <hr>
            <h2>
                {{ $t('%31') }}
            </h2>

            <LoadingButton :loading="deleting">
                <button class="button secundary danger" type="button" @click="deleteMe">
                    <span class="icon trash" />
                    <span>{{ $t('%CJ') }}</span>
                </button>
            </LoadingButton>
        </main>
    </div>
</template>

<script lang="ts" setup>
import type { AutoEncoderPatchType, Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { ComponentWithProperties, defineRoutes, useNavigate, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { CenteredMessage, CenteredMessageButton } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import MemberCountSpan from '@stamhoofd/components/members/components/MemberCountSpan.vue';
import SetupStepRows from '@stamhoofd/components/setupSteps/SetupStepRows.vue';
import { Toast } from '@stamhoofd/components/overlays/Toast.ts';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useBackForward } from '@stamhoofd/components/hooks/useBackForward.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { appToUri, Organization } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';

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
const { goBack, goForward, hasNext, hasPrevious } = useBackForward('organization', props);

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

        GlobalEventBus.sendEvent('organizations-deleted', [props.organization]).catch(console.error);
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
