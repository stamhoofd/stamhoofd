<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" @save="save">
        <h1 class="larger">
            {{ title }}
        </h1>
        <p>{{ $t('%7V') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList v-model="draggableGroups" :draggable="true">
            <template #item="{item: group}">
                <DefaultAgeGroupRow :group="group" @click="editGroup(group)" />
            </template>
        </STList>

        <p>
            <button class="button text" type="button" @click="addGroup">
                <span class="icon add" />
                <span>{{ $t('%7W') }}</span>
            </button>
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePatchPlatform } from '@stamhoofd/components/hooks/usePatchPlatform.ts';
import { useDraggableArray } from '@stamhoofd/components/hooks/useDraggableArray.ts';
import { usePatchArray } from '@stamhoofd/components/hooks/usePatchArray.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { DefaultAgeGroup, Platform, PlatformConfig } from '@stamhoofd/structures';
import { computed, ref } from 'vue';
import DefaultAgeGroupRow from './components/DefaultAgeGroupRow.vue';

const patchPlatform = usePatchPlatform();
const platform = usePlatform();
const errors = useErrors();
const pop = usePop();
const present = usePresent();

const originalGroups = computed(() => platform.value.config.defaultAgeGroups);
const { patched: groups, patch, addArrayPatch, hasChanges } = usePatchArray(originalGroups);
const draggableGroups = useDraggableArray(() => groups.value, addArrayPatch);
const saving = ref(false);

const title = $t('%3M');

async function addGroup() {
    const arr: PatchableArrayAutoEncoder<DefaultAgeGroup> = new PatchableArray();
    const group = DefaultAgeGroup.create({});
    arr.addPut(group);

    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./EditDefaultAgeGroupView.vue'), {
                group,
                isNew: true,
                saveHandler: (patch: AutoEncoderPatchType<DefaultAgeGroup>) => {
                    patch.id = group.id;
                    arr.addPatch(patch);
                    addArrayPatch(arr);
                },
            }),
        ],
    });
}

async function editGroup(group: DefaultAgeGroup) {
    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./EditDefaultAgeGroupView.vue'), {
                group,
                isNew: false,
                saveHandler: (patch: AutoEncoderPatchType<DefaultAgeGroup>) => {
                    const arr: PatchableArrayAutoEncoder<DefaultAgeGroup> = new PatchableArray();
                    arr.addPatch(patch);
                    addArrayPatch(arr);
                },
                deleteHandler: () => {
                    const arr: PatchableArrayAutoEncoder<DefaultAgeGroup> = new PatchableArray();
                    arr.addDelete(group.id);
                    addArrayPatch(arr);
                },
            }),
        ],
    });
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
        await patchPlatform(Platform.patch({
            config: PlatformConfig.patch({
                defaultAgeGroups: patch.value,
            }),
        }));
        new Toast($t('%HA'), 'success green').show();
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }

    saving.value = false;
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
