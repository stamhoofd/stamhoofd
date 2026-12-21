<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" :loading-view="loading" @save="save">
        <h1 class="larger">
            {{ title }}
        </h1>
        <p v-if="!isPlatform">
            {{ $t('%1Gz') }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <template v-if="isPlatform && sortedPeriods.length && currentPeriod.id !== sortedPeriods[0].id && (sortedPeriods[0].startDate.getTime() - new Date().getTime()) < 1000 * 60 * 60 * 24 * 30 * 2">
            <hr>
            <h2>{{ $t('%IU') }} {{ sortedPeriods[0].nameShort }}</h2>
            <p>
                {{ $t("%AD") }}
            </p>

            <ul class="style-list">
                <li>{{ $t('%AH') }}</li>
                <li>{{ $t('%8L') }}</li>
                <li>{{ $t('%8M') }}</li>
                <li>{{ $t('%8N') }}</li>
                <li>{{ $t('%8O') }}</li>
            </ul>

            <p class="style-button-bar">
                <button class="button primary" type="button" @click="setCurrent(sortedPeriods[0])">
                    <span class="icon flag" />
                    <span>{{ $t('%IU') }} {{ sortedPeriods[0].nameShort }}</span>
                </button>
            </p>

            <hr>
            <h2>{{ $t('%3i') }}</h2>
        </template>

        <STList>
            <RegistrationPeriodRow v-for="period of sortedPeriods" :key="period.id" :period="period" :current-period-id="currentPeriod.id" @click="editPeriod(period)" @contextmenu.prevent="isPlatform ? showContextMenu($event, period) : undefined" />
        </STList>

        <p>
            <button class="button text" type="button" @click="addPeriod">
                <span class="icon add" />
                <span>{{ $t('%3g') }}</span>
            </button>
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '#errors/reportCaughtException';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useContext } from '#hooks/useContext.ts';
import { usePatchPlatform } from '#hooks/usePatchPlatform.ts';
import { useRequiredOrganization } from '#hooks/useOrganization.ts';
import { usePatch } from '#hooks/usePatch.ts';
import { usePatchArray } from '#hooks/usePatchArray.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { AutoEncoderPatchType, Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { clearOrganizationPeriodsCache } from '#hooks/networking/useFetchOrganizationRegistrationPeriods';
import { clearRegistrationPeriodsCache, useFetchRegistrationPeriods } from '#hooks/networking/useFetchRegistrationPeriods';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { Organization, RegistrationPeriod } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed, ref } from 'vue';
import { useAppContext } from '#context/appContext.ts';

import RegistrationPeriodRow from './RegistrationPeriodRow.vue';

const errors = useErrors();
const pop = usePop();
const present = usePresent();
const app = useAppContext();

const isPlatform = app === 'admin';

const context = useContext();
const patchPlatform = usePatchPlatform();
const platform = usePlatform();
const organization = isPlatform ? ref(Organization.create({})) as unknown as Ref<Organization> : useRequiredOrganization();

const originalPeriods = ref([]) as Ref<RegistrationPeriod[]>;
const loading = ref(true);
const owner = useRequestOwner();
const loadPeriods = useFetchRegistrationPeriods();

loadData().catch(reportCaughtException('browser.components.edit_registration_periods_view'));

const { patched, patch, addArrayPatch, hasChanges: hasChangesPeriods } = usePatchArray(originalPeriods);
const { patched: patchedPlatform, patch: platformPatch, addPatch: addPlatformPatch, hasChanges: hasChangesPlatform } = usePatch(platform);

const hasChanges = computed(() => {
    return hasChangesPeriods.value || (isPlatform && hasChangesPlatform.value);
});

const saving = ref(false);

const sortedPeriods = computed(() => {
    return patched.value.slice().sort((b, a) => a.startDate.getTime() - b.startDate.getTime());
});

const currentPeriod = computed(() => isPlatform ? patchedPlatform.value.period : (patched.value.find(p => p.id === organization.value.period.period.id) ?? organization.value.period.period));

const title = computed(() => $t('%3i'));

async function addPeriod() {
    const arr: PatchableArrayAutoEncoder<RegistrationPeriod> = new PatchableArray();
    const period = currentPeriod.value.clone();
    period.id = RegistrationPeriod.create({}).id;

    period.startDate.setFullYear(period.startDate.getFullYear() + 1);
    period.endDate.setFullYear(period.endDate.getFullYear() + 1);

    arr.addPut(period);

    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./EditRegistrationPeriodView.vue'), {
                period,
                isNew: true,
                saveHandler: (patch: AutoEncoderPatchType<RegistrationPeriod>) => {
                    patch.id = period.id;
                    arr.addPatch(patch);
                    addArrayPatch(arr);
                },
                deleteHandler: null,
            }),
        ],
    });
}

async function editPeriod(period: RegistrationPeriod) {
    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./EditRegistrationPeriodView.vue'), {
                period,
                isNew: false,
                saveHandler: (patch: AutoEncoderPatchType<RegistrationPeriod>) => {
                    const arr: PatchableArrayAutoEncoder<RegistrationPeriod> = new PatchableArray();
                    arr.addPatch(patch);
                    addArrayPatch(arr);
                },
                deleteHandler: () => {
                    const arr: PatchableArrayAutoEncoder<RegistrationPeriod> = new PatchableArray();
                    arr.addDelete(period.id);
                    addArrayPatch(arr);
                },
            }),
        ],
    });
}

async function showContextMenu(event: MouseEvent, period: RegistrationPeriod) {
    const menu = new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('%IV'),
                disabled: currentPeriod.value.id === period.id,
                action: async () => {
                    await setCurrent(period);
                    return true;
                },
            }),
        ],
    ]);
    menu.show({ clickEvent: event }).catch(reportCaughtException('browser.navigation.context_menu'));
}

async function save() {
    if (saving.value) {
        return;
    }

    saving.value = true;

    try {
        if (!await errors.validator.validate()) {
            saving.value = false;
            return;
        }

        let changedPeriods: RegistrationPeriod[] = [];

        if (hasChangesPeriods.value) {
            const response = await context.value.authenticatedServer.request({
                method: 'PATCH',
                body: patch.value,
                path: '/registration-periods',
                decoder: new ArrayDecoder(RegistrationPeriod as Decoder<RegistrationPeriod>),
                owner,
                shouldRetry: false,
            });
            changedPeriods = response.data;
            clearOrganizationPeriodsCache();
            clearRegistrationPeriodsCache();
        }

        if (isPlatform) {
            const changedPeriod = hasChangesPlatform.value;

            if (changedPeriod) {
                await patchPlatform(platformPatch.value, { shouldRetry: false });
            }

            new Toast($t('%HA'), 'success green').show();

            if (changedPeriod) {
                new Toast($t('%8P'), 'info').setHide(20 * 1000).show();
            }
        } else {
            console.error('Changed periods', changedPeriods);
            for (const period of changedPeriods) {
                if (period.id === organization.value!.period.period.id) {
                    console.error('did set organization!!!!!!!!!!!!!!');
                    organization.value.period.period.deepSet(period);
                }
            }

            new Toast($t('%HA'), 'success green').show();
        }

        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }

    saving.value = false;
}

async function setCurrent(period: RegistrationPeriod) {
    if (isPlatform) {
        addPlatformPatch({ period });
    }
}

async function loadData() {
    loading.value = true;

    try {
        originalPeriods.value = await loadPeriods({ shouldRetry: true });
        loading.value = false;
    } catch (e) {
        Toast.fromError(e).show();
        await pop({ force: true });
        return;
    }
}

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
