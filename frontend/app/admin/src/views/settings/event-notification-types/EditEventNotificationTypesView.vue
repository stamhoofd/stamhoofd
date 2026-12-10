<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" @save="save">
        <h1 class="larger">
            {{ title }}
        </h1>
        <p>
            {{ description }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList v-model="draggableTypes" :draggable="true">
            <template #item="{item: type}">
                <EventNotificationTypeRow :type="type" @click="editType(type)" />
            </template>
        </STList>

        <p>
            <button class="button text" type="button" @click="addType">
                <span class="icon add" />
                <span>{{ $t('%8l') }}</span>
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
import { EventNotificationType, Platform, PlatformConfig } from '@stamhoofd/structures';
import { computed, ref } from 'vue';

import EventNotificationTypeRow from './components/EventNotificationTypeRow.vue';

const errors = useErrors();
const pop = usePop();
const present = usePresent();

const platform = usePlatform();
const patchPlatform = usePatchPlatform();

const originalTypes = computed(() => platform.value.config.eventNotificationTypes);
const { patched: types, patch, addArrayPatch, hasChanges } = usePatchArray(originalTypes);
const draggableTypes = useDraggableArray(() => types.value, addArrayPatch);

const saving = ref(false);

const title = $t('%8m');
const description = $t('%8n');

async function addType() {
    const arr: PatchableArrayAutoEncoder<EventNotificationType> = new PatchableArray();
    const type = EventNotificationType.create({});
    arr.addPut(type);

    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./EditEventNotificationTypeView.vue'), {
                type,
                isNew: true,
                saveHandler: (patch: AutoEncoderPatchType<EventNotificationType>) => {
                    patch.id = type.id;
                    arr.addPatch(patch);
                    addArrayPatch(arr);
                },
            }),
        ],
    });
}

async function editType(type: EventNotificationType) {
    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./EditEventNotificationTypeView.vue'), {
                type,
                isNew: false,
                saveHandler: (patch: AutoEncoderPatchType<EventNotificationType>) => {
                    const arr: PatchableArrayAutoEncoder<EventNotificationType> = new PatchableArray();
                    arr.addPatch(patch);
                    addArrayPatch(arr);
                },
                deleteHandler: () => {
                    const arr: PatchableArrayAutoEncoder<EventNotificationType> = new PatchableArray();
                    arr.addDelete(type.id);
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
                eventNotificationTypes: patch.value,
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
