<template>
    <LoadingViewTransition :error-box="errors.errorBox">
        <div v-if="packageStatus" class="st-view">
            <STNavigationBar :title="title" />

            <main>
                <h1 class="larger">
                    {{ title }}
                </h1>

                <STErrorsDefault :error-box="errors.errorBox" />

                <div class="container">
                    <hr>
                    <h2 class="style-with-button">
                        <div>{{ $t('%1UB') }}</div>
                    </h2>
                    <PaymentMandatesBox :paying-organization-id="organization.id" :selling-organization-id="platform.membershipOrganizationId!" :can-block="true" :can-manage="auth.hasPlatformFullAccess()" />
                </div>

                <div class="container">
                    <hr>
                    <h2 class="style-with-button">
                        <div>{{ $t('%1Qj') }}</div>
                        <div v-if="canEditPackages" class="hover-show">
                            <button class="button icon gray add" type="button" @click="createPackage()" />
                        </div>
                    </h2>

                    <p v-if="packageStatus.packages.length === 0" class="info-box">
                        {{ $t('%1Pn') }}
                    </p>
                    <STList v-else>
                        <STPackageRow v-for="pack of packageStatus.packages" :key="pack.id" :pack="pack" :selectable="canEditPackages" @click="canEditPackages && editPackage(pack)" />
                    </STList>
                </div>
            </main>
        </div>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import LoadingViewTransition from '@stamhoofd/components/containers/LoadingViewTransition.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useAuth } from '@stamhoofd/components/hooks/useAuth';
import { useContext } from '@stamhoofd/components/hooks/useContext';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform';
import PaymentMandatesBox from '@stamhoofd/components/mandates/PaymentMandatesBox.vue';
import { useOrganizationPaymentMandates } from '@stamhoofd/components/mandates/useOrganizationPaymentMandates';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage';
import STPackageRow from '@stamhoofd/components/packages/STPackageRow.vue';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import type { Organization, STPackage } from '@stamhoofd/structures';
import { OrganizationPackagesStatus, STPackageBundle, STPackageBundleHelper } from '@stamhoofd/structures';
import { onMounted, ref } from 'vue';

const props = withDefaults(
    defineProps<{
        organization: Organization;
    }>(),
    {
    });

const title = $t('%1Mm');

const packageStatus = ref<null | OrganizationPackagesStatus>(null);
const errors = useErrors();
const loading = ref(false);
const context = useContext();
const owner = useRequestOwner();
const present = usePresent();
const platform = usePlatform();
const auth = useAuth();
const canEditPackages = auth.hasPlatformFullAccess();

onMounted(() => {
    reload().catch(reportCaughtException('browser.admin.organization_packages_view'));
});

async function reload() {
    if (loading.value) {
        // Should not really happen
        return;
    }

    loading.value = true;

    try {
        const response = await context.value.getAuthenticatedServerForOrganization(props.organization.id).request({
            method: 'GET',
            path: '/organization/packages',
            query: {
                includeExpired: true,
            },
            owner,
            decoder: OrganizationPackagesStatus as Decoder<OrganizationPackagesStatus>,
        });

        packageStatus.value = response.data;
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }

    loading.value = false;
}

async function createPackage() {
    const pack = STPackageBundleHelper.getCurrentPackage(STPackageBundle.Webshops, new Date());
    pack.validAt = new Date();

    await present({
        components: [
            AsyncComponent(() => import('./EditPackageView.vue'), {
                pack,
                isNew: true,
                saveHandler: async (patch: AutoEncoderPatchType<STPackage>) => {
                    const status = OrganizationPackagesStatus.patch({});
                    status.packages.addPut(pack.patch(patch));
                    await applyPatch(status);
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function editPackage(pack: STPackage) {
    await present({
        components: [
            AsyncComponent(() => import('./EditPackageView.vue'), {
                pack,
                isNew: false,
                saveHandler: async (patch: AutoEncoderPatchType<STPackage>) => {
                    const status = OrganizationPackagesStatus.patch({});
                    patch.id = pack.id;
                    status.packages.addPatch(patch);
                    await applyPatch(status);
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function applyPatch(patch: AutoEncoderPatchType<OrganizationPackagesStatus>) {
    const response = await context.value.getAuthenticatedServerForOrganization(props.organization.id).request({
        method: 'PATCH',
        path: '/organization/packages',
        body: patch,
        decoder: OrganizationPackagesStatus as Decoder<OrganizationPackagesStatus>,
    });
    packageStatus.value = response.data;
}

</script>
