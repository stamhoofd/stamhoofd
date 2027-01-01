<template>
    <CategorizedView :title="title" :loading="saving" :deleting="deleting" :disabled="!hasChanges" @save="save" v-on="canDelete ? {delete: doDelete} : {}">
        <STErrorsDefault :error-box="errors.errorBox" />

        <CategorizedBox v-if="!isForResponsibility" icon="settings" :title="$t('%Lb')">
            <template #summary>
                <p class="style-description-small">
                    {{ name }}
                </p>
            </template>

            <STInputBox error-fields="name" :error-box="errors.errorBox" :title="$t(`%vC`)">
                <input v-model="name" class="input" type="text" autocomplete="off" :placeholder="$t(`%ZF`)">
            </STInputBox>
        </CategorizedBox>

        <CategorizedBox icon="key" :title="$t('%Yy')">
            <template #summary>
                <p class="style-description-small">
                    {{ getPermissionLevelName(basePermission) }}
                </p>
            </template>

            <p>{{ $t('%Yz') }}</p>

            <STList>
                <STListItem :selectable="!isLevelLocked(PermissionLevel.None)" :disabled="isLevelLocked(PermissionLevel.None)" element-name="label">
                    <template #left>
                        <Radio v-model="basePermission" :value="PermissionLevel.None" :disabled="isLevelLocked(PermissionLevel.None)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ getPermissionLevelName(PermissionLevel.None) }}
                    </h3>
                    <p v-if="basePermission === PermissionLevel.None" class="style-description-small">
                        {{ $t('%Z0') }}
                    </p>
                </STListItem>

                <STListItem v-if="basePermission === PermissionLevel.Read || auth.hasPlatformFullAccess()" :selectable="!isLevelLocked(PermissionLevel.Read)" :disabled="isLevelLocked(PermissionLevel.Read)" element-name="label">
                    <template #left>
                        <Radio v-model="basePermission" :value="PermissionLevel.Read" :disabled="isLevelLocked(PermissionLevel.Read)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ getPermissionLevelName(PermissionLevel.Read) }}
                    </h3>
                    <p v-if="basePermission === PermissionLevel.Read" class="style-description-small">
                        {{ $t('%Zsl') }}
                    </p>
                </STListItem>

                <STListItem v-if="basePermission === PermissionLevel.Write || auth.hasPlatformFullAccess()" :selectable="!isLevelLocked(PermissionLevel.Write)" :disabled="isLevelLocked(PermissionLevel.Write)" element-name="label">
                    <template #left>
                        <Radio v-model="basePermission" :value="PermissionLevel.Write" :disabled="isLevelLocked(PermissionLevel.Write)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ getPermissionLevelName(PermissionLevel.Write) }}
                    </h3>
                    <p v-if="basePermission === PermissionLevel.Write" class="style-description-small">
                        {{ $t('%Zsl') }}
                    </p>
                </STListItem>

                <STListItem :selectable="!isLevelLocked(PermissionLevel.Full)" :disabled="isLevelLocked(PermissionLevel.Full)" element-name="label">
                    <template #left>
                        <Radio v-model="basePermission" :value="PermissionLevel.Full" :disabled="isLevelLocked(PermissionLevel.Full)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ getPermissionLevelName(PermissionLevel.Full) }}
                    </h3>
                    <p v-if="basePermission === PermissionLevel.Full" class="style-description-small">
                        {{ $t('%Z2') }}
                    </p>
                </STListItem>
            </STList>
        </CategorizedBox>

        <template v-if="basePermission !== PermissionLevel.Full">
            <CategorizedBox v-if="app === 'admin' && (scope === null || scope === 'admin')" icon="company" :title="$t('%Z3')">
                <p>{{ $t('%Z4') }}</p>

                <STList>
                    <ResourcePermissionRow :role="patched" :resource="{id: PermissionsResourceKey.All, name: $t('%53'), type: PermissionsResourceType.OrganizationTags }" :inherited-roles="inheritedRoles" :configurable-access-rights="organizationTagAccessRights" type="resource" @patch:role="addPatch" />

                    <ResourcePermissionRow v-for="tag in tags" :key="tag.id" :role="patched" :inherited-roles="inheritedRoles" :resource="{id: tag.id, name: tag.name, type: PermissionsResourceType.OrganizationTags }" :configurable-access-rights="organizationTagAccessRights" type="resource" @patch:role="addPatch" />

                    <ResourcePermissionRow v-for="resource in getUnlistedResources(PermissionsResourceType.OrganizationTags, patched, tags)" :key="resource.id" :role="patched" :inherited-roles="inheritedRoles" :resource="resource" :configurable-access-rights="organizationTagAccessRights" type="resource" :unlisted="true" @patch:role="addPatch" />
                </STList>
            </CategorizedBox>

            <CategorizedBox v-if="showCategoriesBox" icon="folder" :title="$t('%Z5')">
                <template v-if="organization && canAddCategories" #buttons>
                    <button class="button text only-icon-smartphone" type="button" @click="addCategories">
                        <span class="icon add" />
                        <span>{{ $t('%SN') }}</span>
                    </button>
                </template>

                <p>{{ $t('%Z6') }}</p>

                <STList>
                    <ResourcePermissionRow v-if="canAddAccess(PermissionsResourceType.GroupCategories, PermissionsResourceKey.CurrentPeriod)" :role="patched" :inherited-roles="inheritedRoles" :resource="{id: PermissionsResourceKey.CurrentPeriod, name: $t('%ZsX'), type: PermissionsResourceType.GroupCategories }" :configurable-access-rights="[AccessRight.OrganizationCreateGroups]" type="resource" @patch:role="addPatch" />
                    <ResourcePermissionRow v-if="canAddAccess(PermissionsResourceType.GroupCategories, PermissionsResourceKey.All)" :role="patched" :inherited-roles="inheritedRoles" :resource="{id: PermissionsResourceKey.All, name: $t('%Zsv'), type: PermissionsResourceType.GroupCategories }" :configurable-access-rights="[AccessRight.OrganizationCreateGroups]" type="resource" @patch:role="addPatch" />
                    <ResourcePermissionRow v-for="resource in categoryResources" :key="resource.id" :in-current-period="currentPeriodCategoryIds.has(resource.id)" :role="patched" :inherited-roles="inheritedRoles" :resource="resource" :configurable-access-rights="[AccessRight.OrganizationCreateGroups]" type="resource" @patch:role="addPatch" />
                </STList>
            </CategorizedBox>

            <CategorizedBox v-if="showGroupsBox" icon="group" :title="$t('%Z7')">
                <template v-if="canAddGroups" #buttons>
                    <button class="button text only-icon-smartphone" type="button" @click="addGroups">
                        <span class="icon add" />
                        <span>{{ $t('%SN') }}</span>
                    </button>
                </template>

                <STList>
                    <ResourcePermissionRow v-if="canAddAccess(PermissionsResourceType.Groups, PermissionsResourceKey.CurrentPeriod)" :role="patched" :inherited-roles="inheritedRoles" :resource="{id: PermissionsResourceKey.CurrentPeriod, name: $t('%ZsK'), type: PermissionsResourceType.Groups }" :configurable-access-rights="[AccessRight.EventWrite]" type="resource" @patch:role="addPatch" />
                    <ResourcePermissionRow v-if="canAddAccess(PermissionsResourceType.Groups, PermissionsResourceKey.All)" :role="patched" :inherited-roles="inheritedRoles" :resource="{id: PermissionsResourceKey.All, name: $t('%ZsI'), type: PermissionsResourceType.Groups }" :configurable-access-rights="[AccessRight.EventWrite]" type="resource" @patch:role="addPatch" />
                    <ResourcePermissionRow v-for="resource in groupResources" :key="resource.id" :in-current-period="currentPeriodGroupIds.has(resource.id)" :role="patched" :inherited-roles="inheritedRoles" :resource="resource" :configurable-access-rights="[AccessRight.EventWrite]" type="resource" @patch:role="addPatch" />
                </STList>
            </CategorizedBox>

            <CategorizedBox v-if="showEventsBox" icon="calendar" :title="$t('%uB')">
                <template v-if="canAddEvents" #buttons>
                    <button class="button text only-icon-smartphone" type="button" @click="addEvents">
                        <span class="icon add" />
                        <span>{{ $t('%SN') }}</span>
                    </button>
                </template>

                <p v-if="$isStamhoofd">
                    <I18nComponent :t="$t('%ZsF')">
                        <template #button="{content}">
                            <a class="inline-link" :href="$domains.getDocs('toegang-activiteiten')" target="_blank">
                                {{ content }}
                            </a>
                        </template>
                    </I18nComponent>
                </p>
                <p v-else>
                    {{ $t('%Zsm') }}
                </p>

                <STList>
                    <ResourcePermissionRow v-if="canAddAccess(PermissionsResourceType.Events, PermissionsResourceKey.CurrentPeriod)" :role="patched" :inherited-roles="inheritedRoles" :resource="{id: PermissionsResourceKey.CurrentPeriod, name: $t('%Zsg'), type: PermissionsResourceType.Events }" type="resource" @patch:role="addPatch" />
                    <ResourcePermissionRow v-if="canAddAccess(PermissionsResourceType.Events, PermissionsResourceKey.All)" :role="patched" :inherited-roles="inheritedRoles" :resource="{id: PermissionsResourceKey.All, name: $t('%ZsM'), type: PermissionsResourceType.Events }" type="resource" @patch:role="addPatch" />
                    <!-- National events are not managed through their type -->
                    <template v-if="isOrganizationRole">
                        <ResourcePermissionRow v-for="eventType in eventTypes" :key="eventType.id" :role="patched" :inherited-roles="inheritedRoles" :resource="{id: eventType.id, name: eventType.name, description: $t('Alle activiteiten van dit type'), type: PermissionsResourceType.EventTypes }" type="resource" @patch:role="addPatch" />
                        <ResourcePermissionRow v-for="resource in getUnlistedResources(PermissionsResourceType.EventTypes, patched, eventTypes)" :key="resource.id" :role="patched" :inherited-roles="inheritedRoles" :resource="{...resource, description: $t('Alle activiteiten van dit type')}" type="resource" :unlisted="true" @patch:role="addPatch" />
                    </template>
                    <ResourcePermissionRow v-for="resource in eventResources" :key="resource.id" :in-current-period="false" :role="patched" :inherited-roles="inheritedRoles" :resource="resource" type="resource" @patch:role="addPatch" />
                </STList>
            </CategorizedBox>

            <CategorizedBox v-if="showOrganizationMemberData || judicialRecordAccessRights.length" icon="privacy" :title="$t('%Z9')">
                <p>{{ $t('%ZA') }}</p>

                <STList>
                    <template v-if="showOrganizationMemberData">
                        <AccessRightPermissionRow :access-right="AccessRight.MemberReadFinancialData" :inherited-roles="inheritedRoles" :role="patched" @patch:role="addPatch" />

                        <AccessRightPermissionRow :access-right="AccessRight.MemberWriteFinancialData" :inherited-roles="inheritedRoles" :role="patched" @patch:role="addPatch" />

                        <AccessRightPermissionRow :access-right="AccessRight.MemberManageNRN" :inherited-roles="inheritedRoles" :role="patched" @patch:role="addPatch" />
                    </template>

                    <AccessRightPermissionRow v-for="accessRight in judicialRecordAccessRights" :key="accessRight" :access-right="accessRight" :inherited-roles="inheritedRoles" :role="patched" @patch:role="addPatch" />

                    <template v-if="showOrganizationMemberData">
                        <ResourcePermissionRow :role="patched" :resource="{id: PermissionsResourceKey.All, name: $t('%1eC'), type: PermissionsResourceType.RecordCategories }" :inherited-roles="inheritedRoles" :configurable-access-rights="[]" type="resource" @patch:role="addPatch" />

                        <ResourcePermissionRow v-for="{recordCategory, organization: recordCategoryOrganization} in recordCategories" :key="recordCategory.id" :role="patched" :inherited-roles="inheritedRoles" :resource="{id: recordCategory.id, name: recordCategory.name.toString(), type: PermissionsResourceType.RecordCategories, description: !recordCategoryOrganization ? $t('%CS') : $t('%CT') }" :configurable-access-rights="[]" type="resource" @patch:role="addPatch" />

                        <ResourcePermissionRow v-for="resource in getUnlistedResources(PermissionsResourceType.RecordCategories, patched, recordCategories.map(r => r.recordCategory))" :key="resource.id" :role="patched" :inherited-roles="inheritedRoles" :resource="resource" :configurable-access-rights="[]" type="resource" :unlisted="true" @patch:role="addPatch" />
                    </template>
                </STList>
            </CategorizedBox>

            <CategorizedBox v-if="senders.length" icon="email" :title="$t('%1DK')">
                <p>{{ $t('%1D6') }}</p>

                <STList>
                    <ResourcePermissionRow
                        :role="patched"
                        :inherited-roles="inheritedRoles"
                        :resource="{id: PermissionsResourceKey.All, name: $t('%1D8'), type: PermissionsResourceType.Senders }"
                        type="resource"
                        @patch:role="addPatch"
                    />
                    <ResourcePermissionRow
                        v-for="sender in senders"
                        :key="sender.id"
                        :role="patched"
                        :inherited-roles="inheritedRoles"
                        :resource="{id: sender.id, name: sender.name || sender.email, description: sender.name ? sender.email : '' , type: PermissionsResourceType.Senders }"
                        type="resource"
                        @patch:role="addPatch"
                    />

                    <ResourcePermissionRow
                        v-for="resource in getUnlistedResources(PermissionsResourceType.Senders, patched, senders)"
                        :key="resource.id"
                        :role="patched"
                        :inherited-roles="inheritedRoles"
                        :resource="resource"
                        type="resource"
                        :unlisted="true"
                        @patch:role="addPatch"
                    />
                    <AccessRightPermissionRow :access-right="AccessRight.ManageEmailTemplates" :inherited-roles="inheritedRoles" :role="patched" @patch:role="addPatch" />
                </STList>
            </CategorizedBox>

            <CategorizedBox v-if="enableWebshopModule" icon="basket" :title="$t('%1Pd')">
                <p>{{ $t('%Z8') }}</p>

                <STList>
                    <AccessRightPermissionRow :access-right="AccessRight.OrganizationCreateWebshops" :inherited-roles="inheritedRoles" :role="patched" @patch:role="addPatch" />
                    <ResourcePermissionRow :role="patched" :inherited-roles="inheritedRoles" :resource="{id: PermissionsResourceKey.All, name: $t('%1AW'), type: PermissionsResourceType.Webshops }" :configurable-access-rights="[]" type="resource" @patch:role="addPatch" />
                    <ResourcePermissionRow v-for="webshop in webshops" :key="webshop.id" :role="patched" :inherited-roles="inheritedRoles" :resource="{id: webshop.id, name: webshop.meta.name.toString(), type: PermissionsResourceType.Webshops }" :configurable-access-rights="webshop.hasTickets ? [AccessRight.WebshopScanTickets] : []" type="resource" @patch:role="addPatch" />
                    <ResourcePermissionRow v-for="resource in getUnlistedResources(PermissionsResourceType.Webshops, patched, webshops)" :key="resource.id" :role="patched" :inherited-roles="inheritedRoles" :resource="resource" :configurable-access-rights="[AccessRight.WebshopScanTickets]" type="resource" :unlisted="true" @patch:role="addPatch" />
                </STList>
            </CategorizedBox>

            <CategorizedBox v-if="app !== 'admin' || scope === 'organization'" icon="card" :title="$t('%tx')">
                <STList>
                    <AccessRightPermissionRow :access-right="AccessRight.OrganizationFinanceDirector" :inherited-roles="inheritedRoles" :role="patched" @patch:role="addPatch" />

                    <AccessRightPermissionRow :access-right="AccessRight.OrganizationManagePayments" :inherited-roles="inheritedRoles" :role="patched" @patch:role="addPatch" />
                </STList>
            </CategorizedBox>
        </template>

        <CategorizedBox v-if="!isNew && !isForResponsibility" icon="user" :title="$t('%ZD')">
            <Spinner v-if="loading" />
            <template v-else>
                <p v-if="filteredAdmins.length === 0" class="info-box">
                    {{ $t('%ZE') }}
                </p>
                <STList v-else>
                    <STListItem v-for="admin in filteredAdmins" :key="admin.id">
                        <h2 class="style-title-list">
                            {{ admin.firstName }} {{ admin.lastName }}
                        </h2>
                        <p class="style-description-small">
                            {{ admin.email }}
                        </p>
                    </STListItem>
                </STList>
            </template>
        </CategorizedBox>
    </CategorizedView>
</template>

<script setup lang="ts">
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { ComponentWithProperties, NavigationController, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useAppContext } from '#context/appContext.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useEventTypes } from '#hooks/useEventTypes.ts';
import { useFeatureFlag } from '#hooks/useFeatureFlag.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePatch } from '#hooks/usePatch.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import CategorizedBox from '#layout/categorized-view/CategorizedBox.vue';
import CategorizedView from '#layout/categorized-view/CategorizedView.vue';
import Spinner from '#Spinner.vue';
import I18nComponent from '@stamhoofd/frontend-i18n/I18nComponent';
import type { OrganizationRegistrationPeriod, PermissionRoleDetailed, RegistrationPeriod, User, WebshopPreview } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { getGroupTypeName, getPermissionLevelName, getPermissionLevelNumber, getUnlistedResources, GroupType, hasJudicialRecordFeature, maximumPermissionlevel, PermissionRoleForResponsibility, PermissionsResourceKey, ResourcePermissions } from '@stamhoofd/structures';
import { eventTypesFeatureFlag } from '@stamhoofd/structures/helpers/eventTypesFeature.js';
import { Sorter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref } from 'vue';
import AccessRightPermissionRow from './components/AccessRightPermissionRow.vue';
import ResourcePermissionRow from './components/ResourcePermissionRow.vue';
import { useAdmins } from './hooks/useAdmins';
import { useSearchEventsInPeriod } from '#hooks/networking/useGetEvents.ts';

const errors = useErrors();
const auth = useAuth();
const saving = ref(false);
const deleting = ref(false);

const props = withDefaults(
    defineProps<{
        role: PermissionRoleDetailed | PermissionRoleForResponsibility;
        inheritedRoles?: (PermissionRoleDetailed | PermissionRoleForResponsibility)[];
        isNew: boolean;
        saveHandler: (p: AutoEncoderPatchType<PermissionRoleDetailed | PermissionRoleForResponsibility>) => Promise<void>;
        deleteHandler?: (() => Promise<void>) | null;
        scope?: 'organization' | 'admin' | null;
    }>(), {
        scope: null,
        inheritedRoles: () => [],
        deleteHandler: null,
    },
);

const app = useAppContext();
const enableWebshopModule = computed(() => (organization.value?.meta?.packages.useWebshops ?? false));
const pop = usePop();
const present = usePresent();
const isForResponsibility = props.role instanceof PermissionRoleForResponsibility;
const canDelete = !props.isNew && !!props.deleteHandler;

const title = computed(() => {
    if (props.role instanceof PermissionRoleForResponsibility) {
        return $t('%uN') + ' ' + props.role.name;
    }
    return props.isNew ? $t('%uO') : props.role.name;
});

const { sortedAdmins, loading, getUnloadedPermissions } = useAdmins();
const organization = useOrganization();
const platform = usePlatform();
const $feature = useFeatureFlag();
const { patched, addPatch, hasChanges, patch } = usePatch(props.role);
const searchEventsInPeriod = useSearchEventsInPeriod();
const webshops: Ref<WebshopPreview[]> = computed(() => organization.value?.webshops ?? []);
const tags = computed(() => platform.value.config.tags);
const recordCategories = computed(() => {
    const base = (organization.value?.meta.recordsConfiguration.recordCategories?.slice() ?? []).map(r => ({
        organization: organization.value,
        recordCategory: r,
    }));

    for (const r of platform.value.config.recordsConfiguration.recordCategories) {
        base.push({
            organization: null,
            recordCategory: r,
        });
    }

    return base;
});

const senders = computed(() => {
    if (organization.value && props.scope !== 'admin') {
        return organization.value?.privateMeta?.emails ?? [];
    }
    return platform.value.privateConfig?.emails ?? [];
});

const allRoles = computed(() => [patched.value, ...props.inheritedRoles]);

const organizationTagAccessRights = computed(() => {
    if ($feature('event-notifications')) {
        return [AccessRight.EventWrite, AccessRight.OrganizationFinanceDirector, AccessRight.OrganizationEventNotificationReviewer, AccessRight.PlatformCreateOrganizations];
    }
    return [AccessRight.EventWrite, AccessRight.OrganizationFinanceDirector, AccessRight.PlatformCreateOrganizations];
});

const isOrganizationRole = computed(() => app !== 'admin' || props.scope === 'organization');
const showOrganizationMemberData = computed(() => isOrganizationRole.value && !!organization.value?.meta.packages.useMembers);

/**
 * A right of an organization role holds for the members of that organization, a right of a platform role for
 * every member the user may read. In platform mode a review binds every organization the member is registered
 * in, so only a platform role can grant it.
 */
const judicialRecordAccessRights = computed(() => {
    if (isOrganizationRole.value) {
        if (!showOrganizationMemberData.value || !hasJudicialRecordFeature({ platform: platform.value, organization: organization.value })) {
            return [];
        }
        return STAMHOOFD.userMode === 'organization'
            ? [AccessRight.MemberViewJudicialRecord, AccessRight.MemberReviewJudicialRecord]
            : [AccessRight.MemberViewJudicialRecord];
    }

    if (!hasJudicialRecordFeature({ platform: platform.value })) {
        return [];
    }
    return [AccessRight.MemberViewJudicialRecord, AccessRight.MemberReviewJudicialRecord];
});

/**
 * The resources of a type that are explicitly granted by this role or one of the inherited roles,
 * named after the name that was stored when the permission was added.
 */
function grantedResources(type: PermissionsResourceType) {
    const rows: { id: string; name: string; type: PermissionsResourceType }[] = [];
    const ids = new Set<string>();

    for (const role of allRoles.value) {
        for (const resource of getUnlistedResources(type, role, [])) {
            if (ids.has(resource.id) || !resourceAddsAccess(type, resource.id)) {
                continue;
            }
            ids.add(resource.id);
            rows.push(resource);
        }
    }

    rows.sort((a, b) => Sorter.byStringValue(a.name, b.name));
    return rows;
}

function resourceAddsAccess(type: PermissionsResourceType, id: string) {
    return allRoles.value.some((role) => {
        const resource = role.resources.get(type)?.get(id);
        return !!resource && addsAccess(resource, type);
    });
}

/** What the role already grants for every resource of a type, in every period. */
function getResourceCoverage(type: PermissionsResourceType, options?: { withAllResources?: boolean }) {
    const coverage = ResourcePermissions.create({});

    for (const role of allRoles.value) {
        coverage.add(ResourcePermissions.baseline(role));

        const all = (options?.withAllResources ?? true) ? role.resources.get(type)?.get(PermissionsResourceKey.All) : undefined;
        if (all) {
            coverage.add(all);
        }
    }

    return coverage;
}

function addsAccess(resource: ResourcePermissions, type: PermissionsResourceType) {
    return !resource.isCoveredBy(getResourceCoverage(type));
}

function canAddAccess(type: PermissionsResourceType, key: PermissionsResourceKey) {
    return getResourceCoverage(type, { withAllResources: key === PermissionsResourceKey.CurrentPeriod }).level !== PermissionLevel.Full;
}

const groupResources = computed(() => grantedResources(PermissionsResourceType.Groups));

const categoryResources = computed(() => grantedResources(PermissionsResourceType.GroupCategories));

const allEventTypes = useEventTypes();
const eventTypes = computed(() => {
    if ($feature(eventTypesFeatureFlag)) {
        return allEventTypes.value;
    }
    // Access that was given before keeps working, so it can still be taken away
    return allEventTypes.value.filter(({ id }) => allRoles.value.some(role => role.resources.get(PermissionsResourceType.EventTypes)?.has(id)));
});

const hasEventTypeAccess = computed(() => isOrganizationRole.value && allRoles.value.some(role => !!role.resources.get(PermissionsResourceType.EventTypes)?.size));

const eventResources = computed(() => grantedResources(PermissionsResourceType.Events));

const currentPeriodGroupIds = computed(() => new Set(organization.value?.period.groups.map(g => g.id)));

const currentPeriodCategoryIds = computed(() => new Set(organization.value?.period.settings.categories.map(c => c.id)));

const canAddGroups = computed(() => !!organization.value && canAddAccess(PermissionsResourceType.Groups, PermissionsResourceKey.CurrentPeriod));
const canAddCategories = computed(() => !!organization.value && canAddAccess(PermissionsResourceType.GroupCategories, PermissionsResourceKey.CurrentPeriod));

async function addGroups() {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('./EditResourcePermissionsView.vue'), {
                    title: $t('%aT'),
                    role: patched.value,
                    inheritedRoles: props.inheritedRoles,
                    type: PermissionsResourceType.Groups,
                    configurableAccessRights: [AccessRight.EventWrite],
                    getResources: ({ organizationPeriod }: { organizationPeriod: OrganizationRegistrationPeriod }) => [
                        ...organizationPeriod.adminCategoryTree.getAllGroups(),
                        ...organizationPeriod.waitingLists,
                    ].map(group => ({
                        id: group.id,
                        name: group.settings.getNameWithPeriod(),
                        type: PermissionsResourceType.Groups,
                        description: group.type === GroupType.WaitingList ? getGroupTypeName(group.type) : undefined,
                    })),
                    saveHandler: addPatch,
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function addCategories() {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('./EditResourcePermissionsView.vue'), {
                    title: $t('%Z5'),
                    role: patched.value,
                    inheritedRoles: props.inheritedRoles,
                    type: PermissionsResourceType.GroupCategories,
                    configurableAccessRights: [AccessRight.OrganizationCreateGroups],
                    getResources: ({ organizationPeriod }: { organizationPeriod: OrganizationRegistrationPeriod }) => organizationPeriod.adminCategoryTree.getAllCategories().map(category => ({
                        id: category.id,
                        name: category.getName(organizationPeriod) + ' (' + organizationPeriod.period.nameShort + ')',
                        type: PermissionsResourceType.GroupCategories,
                    })),
                    saveHandler: addPatch,
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function addEvents() {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('./EditResourcePermissionsView.vue'), {
                    title: $t('%uB'),
                    role: patched.value,
                    inheritedRoles: props.inheritedRoles,
                    type: PermissionsResourceType.Events,
                    handlesSearch: true,
                    getResources: async ({ period, search }: { period: RegistrationPeriod; search: string }) => {
                        const events = await searchEventsInPeriod({
                            period,
                            search,
                            // Without an organization these are platform roles, which only govern national and regional events
                            filter: organization.value ? { organizationId: organization.value.id } : { organizationId: null },
                        });
                        return events.map(event => ({
                            id: event.id,
                            name: event.getNameWithPeriod(),
                            type: PermissionsResourceType.Events,
                            description: event.dateRange,
                        }));
                    },
                    saveHandler: addPatch,
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

const showGroupsBox = computed(() => organization.value?.meta?.packages.useMembers || groupResources.value.length > 0);

const showCategoriesBox = computed(() => organization.value?.meta?.packages.useMembers || categoryResources.value.length > 0);

const showEventsBox = computed(() => app === 'admin' || !!(organization.value?.meta.packages.useMembers && organization.value.meta.enableCalendar !== false) || eventResources.value.length > 0 || hasEventTypeAccess.value);

const canAddEvents = computed(() => canAddAccess(PermissionsResourceType.Events, PermissionsResourceKey.CurrentPeriod));

const save = async () => {
    if (saving.value || deleting.value) {
        return;
    }
    saving.value = true;
    try {
        if (!isForResponsibility && name.value.length === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: $t('%uP'),
                field: 'name',
            });
        }
        await props.saveHandler(patch.value);
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    saving.value = false;
};

const doDelete = async () => {
    if (saving.value || deleting.value) {
        return;
    }

    if (!props.deleteHandler) {
        return;
    }

    if (!await CenteredMessage.confirm({
        title: patched.value.name ? $t('%Zmp', { name: patched.value.name }) : $t('%uQ'),
        confirmText: $t('%CJ'),
        description: $t('%ZnR'),
        destructive: true,
        availabilityDelay: 2_000,
    })) {
        return;
    }

    deleting.value = true;
    try {
        await props.deleteHandler();
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }

    deleting.value = false;
};

const hasAdminRole = (admin: User) => {
    const permissions = getUnloadedPermissions(admin);
    return permissions?.hasRole(props.role) ?? false;
};

const filteredAdmins = computed(() => sortedAdmins.value.filter(a => hasAdminRole(a)));

const name = computed({
    get: () => patched.value.name,
    set: name => addPatch({ name }),
});

const lockedMinimumLevel = computed(() => {
    const arr: PermissionLevel[] = [];

    for (const role of props.inheritedRoles) {
        arr.push(role.level);
    }

    return maximumPermissionlevel(...arr);
});

const isLevelLocked = (level: PermissionLevel) => getPermissionLevelNumber(level) < getPermissionLevelNumber(lockedMinimumLevel.value);

const basePermission = computed({
    get: () => maximumPermissionlevel(lockedMinimumLevel.value, patched.value.level),
    set: (level) => {
        if (isLevelLocked(level)) {
            return;
        }
        addPatch({ level });
    },
});

const shouldNavigateAway = async () => {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
};

defineExpose({
    shouldNavigateAway,
});
</script>
