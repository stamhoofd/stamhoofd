<template>
    <div class="st-view">
        <STNavigationBar :title="title" />

        <main>
            <h1>
                {{ title }}
            </h1>

            <p>
                {{ $t('%Lo') }}
            </p>

            <Spinner v-if="loadingGroups" />
            <STList v-else-if="groups.length">
                <STListItem v-for="group in groups" :key="group.id" :selectable="true" @click="restoreGroup($event, group)">
                    <template #left>
                        <GroupThumbnail :group="group" />
                    </template>

                    <h2 class="style-title-list">
                        {{ group.settings.name }}
                    </h2>
                    <p v-if="group.deletedAt" class="style-description-small">
                        {{ $t('%Lp') }} {{ formatDate(group.deletedAt) }}
                    </p>

                    <template #right>
                        <span class="icon undo gray" />
                    </template>
                </STListItem>
            </STList>
            <p v-else class="info-box">
                {{ $t('%Lq') }}
            </p>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import GroupThumbnail from '@stamhoofd/components/thumbnails/GroupThumbnail.vue';
import Spinner from '@stamhoofd/components/Spinner.vue';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { usePatchOrganizationPeriod } from '@stamhoofd/components/hooks/networking/usePatchOrganizationPeriod';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import type { GroupCategoryTree } from '@stamhoofd/structures';
import { Group, GroupCategory, OrganizationRegistrationPeriod, OrganizationRegistrationPeriodSettings } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref } from 'vue';

const props = defineProps<{
    period: OrganizationRegistrationPeriod;
}>();

const organizatioPeriodId = props.period.id;
const periodId = props.period.period.id;

const loadingGroups = ref(true);
const groups: Ref<Group[]> = ref([]);
const title = computed(() => `${$t('%CR')} (${props.period.period.nameShort ?? '?'})`);
const context = useContext();
const organizationManager = useOrganizationManager();
const allCategories = computed(() => props.period.getCategoryTree({
    admin: true,
    permissions: context.value.auth.permissions,
}).getAllCategories().filter(c => c.categories.length === 0));
const owner = useRequestOwner();
const patchOrganizationPeriod = usePatchOrganizationPeriod();

load().catch(reportCaughtException('browser.dashboard.group_trash_view'));

function formatDate(date: Date) {
    return Formatter.dateTime(date);
}

async function load() {
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/organization/deleted-groups',
            decoder: new ArrayDecoder(Group as Decoder<Group>),
            owner,
        });

        groups.value = response.data.filter(g => g.periodId === periodId);
    } catch (e) {
        Toast.fromError(e).show();
    }
    loadingGroups.value = false;
}

async function restoreGroup(event: TouchEvent | MouseEvent | undefined, group: Group) {
    if (allCategories.value.length === 0) {
        const toast = Toast.error($t('%5Y'));
        toast.show();
        return;
    }

    if (allCategories.value.length === 1) {
        await restoreTo(group, allCategories.value[0]);
        return;
    }

    const menu = new ContextMenu([
        allCategories.value.map(cat =>
            new ContextMenuItem({
                name: cat.settings.name,
                rightText: cat.groupIds.length + '',
                action: () => {
                    restoreTo(group, cat).catch(reportCaughtException('browser.dashboard.group_trash_view'));
                    return true;
                },
            }),
        ),
    ]);
    menu.show({ clickEvent: event }).catch(reportCaughtException('browser.navigation.context_menu'));
}

async function restoreTo(group: Group, cat: GroupCategoryTree) {
    if (!(await CenteredMessage.confirm({
        title: `${group.settings.name.toString()} terugzetten naar ${cat.settings.name}?`,
        confirmText: 'Ja, terugzetten',
    }))) {
        return;
    }

    const settings = OrganizationRegistrationPeriodSettings.patch({});
    const catPatch = GroupCategory.patch({ id: cat.id });

    if (cat.groupIds.filter(id => id === group.id).length > 1) {
        // Not fixable, we need to set the ids manually
        const cleaned = cat.groupIds.filter(id => id !== group.id);
        cleaned.push(group.id);
        catPatch.groupIds = cleaned as any;
    } else {
        // We need to delete it to fix issues if it is still there
        catPatch.groupIds.addDelete(group.id);
        catPatch.groupIds.addPut(group.id);
    }

    settings.categories.addPatch(catPatch);

    const patch = OrganizationRegistrationPeriod.patch({
        id: organizatioPeriodId,
        settings,
    });

    patch.groups.addPatch(Group.patch({
        id: group.id,
        deletedAt: null,
    }));

    try {
        await patchOrganizationPeriod(props.period, patch);
    } catch (e) {
        Toast.fromError(e).show();
    }

    load().catch(reportCaughtException('browser.dashboard.group_trash_view'));
}
</script>
