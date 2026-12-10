<template>
    <ReviewSetupStepView :type="SetupStepType.Groups">
        <template #top>
            <p>{{ $t('%AK') }}</p>
        </template>

        <p v-if="areAllGroupsClosed" class="warning-box">
            {{ $t('%AL') }}
        </p>

        <div v-for="category in tree.categories" :key="category.id" class="container">
            <hr>
            <h2>{{ category.settings.name }}</h2>
            <STList class="info">
                <GroupReview v-for="group in category.groups" :key="group.id" :group="group" @click="editGroup(group)" />
            </STList>
        </div>
    </ReviewSetupStepView>
</template>

<script lang="ts" setup>
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';

import PromiseView from '@stamhoofd/components/containers/PromiseView.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { usePatchOrganizationPeriod } from '@stamhoofd/components/hooks/networking/usePatchOrganizationPeriod';
import type { Group, OrganizationRegistrationPeriod } from '@stamhoofd/structures';
import { GroupStatus, SetupStepType } from '@stamhoofd/structures';
import { computed } from 'vue';
import GroupReview from './GroupReview.vue';
import ReviewSetupStepView from './ReviewSetupStepView.vue';

const auth = useAuth();
const $organization = useOrganization();
const present = usePresent();
const organizationManager = useOrganizationManager();
const patchOrganizationPeriod = usePatchOrganizationPeriod();

const period = computed(() => $organization.value!.period);

const tree = computed(() => period.value?.getCategoryTree({
    permissions: auth.permissions,
    maxDepth: 1,
    smartCombine: true,
}));

const allGroups = computed(() => tree.value.getAllGroups());
const areAllGroupsClosed = computed(() => allGroups.value.every(g => g.status === GroupStatus.Closed));

async function editGroup(group: Group) {
    const displayedComponent = new ComponentWithProperties(NavigationController, {
        root: new ComponentWithProperties(PromiseView, {
            promise: async () => {
                try {
                    // Make sure we have an up to date group
                    await organizationManager.value.forceUpdate();
                    return AsyncComponent(() => import('@stamhoofd/components/groups/EditGroupView.vue'), {
                        period: period.value,
                        groupId: group.id,
                        iswNew: false,
                        saveHandler: async (patch: AutoEncoderPatchType<OrganizationRegistrationPeriod>) => {
                            await patchOrganizationPeriod(period.value, patch);
                        },
                    });
                } catch (e) {
                    Toast.fromError(e).show();
                    throw e;
                }
            },
        }),
    });

    await present({
        animated: true,
        adjustHistory: true,
        modalDisplayStyle: 'popup',
        components: [
            displayedComponent,
        ],
    });
}
</script>
