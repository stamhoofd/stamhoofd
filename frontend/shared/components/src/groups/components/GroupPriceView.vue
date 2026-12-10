<template>
    <SaveView :loading="saving" :title="title" :disabled="!hasChanges" :deleting="deleting" @save="save" v-on="!isNew && deleteHandler ? {delete: deleteMe} : {}">
        <h1>
            {{ title }}
        </h1>
        <STErrorsDefault :error-box="errors.errorBox" />

        <GroupPriceBox :period="patchedPeriod" :price="patched" :group="patchedGroup" :errors="errors" :default-membership-type-id="defaultMembershipTypeId" :show-name-always="showNameAlways" :validator="errors.validator" @patch:period="addPeriodPatch" @patch:price="addPatch" />
    </SaveView>
</template>

<script setup lang="ts">
import type { AutoEncoderPatchType, PartialWithoutMethods, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { usePop } from '@stamhoofd/browser-navigation';
import type { OrganizationRegistrationPeriod } from '@stamhoofd/structures';
import { Group, GroupPrice, GroupSettings } from '@stamhoofd/structures';
import { computed, ref } from 'vue';
import { useErrors } from '../../errors/useErrors';
import { usePatch } from '#hooks/usePatch.ts';
import { CenteredMessage } from '../../overlays/CenteredMessage';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

import GroupPriceBox from './GroupPriceBox.vue';

const props = withDefaults(
    defineProps<{
        price: GroupPrice;
        group: Group;
        isNew: boolean;
        period: OrganizationRegistrationPeriod;
        saveHandler: (period: AutoEncoderPatchType<OrganizationRegistrationPeriod>) => Promise<void>;
        deleteHandler?: (() => Promise<void>) | null;
        showToasts?: boolean;
        defaultMembershipTypeId?: string | null;
        showNameAlways?: boolean;
    }>(),
    {
        deleteHandler: null,
        showToasts: true,
        defaultMembershipTypeId: null,
        showNameAlways: false,
    },
);

const { patched: patchedPeriod, hasChanges, addPatch: addPeriodPatch, patch: periodPatch } = usePatch(props.period);
const patchedGroup = computed(() => {
    return patchedPeriod.value.groups.find(g => g.id === props.group.id) ?? props.group;
});
const patched = computed(() => {
    return patchedGroup.value.settings.prices.find(p => p.id === props.price.id) ?? props.price;
});

function addGroupPatch(patch: PartialWithoutMethods<AutoEncoderPatchType<Group>>) {
    const groups: PatchableArrayAutoEncoder<Group> = new PatchableArray();
    groups.addPatch(Group.patch({ id: props.group.id, ...patch }));
    addPeriodPatch({ groups });
}

function addPatch(patch: PartialWithoutMethods<AutoEncoderPatchType<GroupPrice>>) {
    const prices: PatchableArrayAutoEncoder<GroupPrice> = new PatchableArray();
    prices.addPatch(GroupPrice.patch({ id: props.price.id, ...patch }));
    addGroupPatch({ settings: GroupSettings.patch({ prices }) });
}

// const { patched, hasChanges, addPatch, patch } = usePatch(props.price);

const errors = useErrors();
const saving = ref(false);
const deleting = ref(false);

const pop = usePop();

const title = computed(() => {
    return props.isNew ? $t('%6F') : $t('%6G');
});

async function save() {
    if (deleting.value || saving.value) {
        return;
    }

    saving.value = true;
    try {
        if (!await errors.validator.validate()) {
            saving.value = false;
            return;
        }
        await props.saveHandler(periodPatch.value);
        await pop({ force: true });
    } catch (e) {
        Toast.fromError(e).show();
    } finally {
        saving.value = false;
    }
}

async function deleteMe() {
    if (!await CenteredMessage.confirm({
        title: patched.value.name.toString() ? $t('%Zmp', { name: patched.value.name.toString() }) : $t('%6H'),
        confirmText: $t('%55'),
        description: $t('%6I'),
        destructive: true,
        availabilityDelay: 2_000,
    })) {
        return;
    }
    if (deleting.value || saving.value || !props.deleteHandler) {
        return;
    }

    deleting.value = true;
    try {
        await props.deleteHandler();
        if (props.showToasts) {
            Toast.success($t('%1FX')).show();
        }
        await pop({ force: true });
    } catch (e) {
        Toast.fromError(e).show();
    } finally {
        deleting.value = false;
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
