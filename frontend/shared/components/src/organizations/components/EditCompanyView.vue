<template>
    <SaveView :loading="saving" :title="title" :disabled="(!hasChanges && !isNew && !companyInput?.hasOutdatedVATNumber) || companyInput?.isBlocked" class="group-edit-view" :deleting="deleting" @save="save" v-on="!isNew && deleteHandler ? {delete: deleteMe} : {}">
        <h1>
            {{ title }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />
        <OrganizationCompanyInputBox ref="companyInput" :company="patched" :validator="errors.validator" :is-new="isNew" @patch:company="addPatch" />
    </SaveView>
</template>

<script setup lang="ts">
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { usePatch } from '#hooks/usePatch.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { usePop } from '@stamhoofd/browser-navigation';
import type { Company } from '@stamhoofd/structures';
import { computed, ref, useTemplateRef } from 'vue';
import OrganizationCompanyInputBox from './OrganizationCompanyInputBox.vue';

const props = withDefaults(
    defineProps<{
        company: Company;
        isNew: boolean;
        saveHandler: (group: AutoEncoderPatchType<Company>) => Promise<void>;
        deleteHandler?: (() => Promise<void>) | null;
    }>(),
    {
        deleteHandler: null,
    },
);

const { patched, hasChanges, addPatch, patch } = usePatch(props.company);
const errors = useErrors();
const companyInput = useTemplateRef('companyInput');
const saving = ref(false);
const deleting = ref(false);

const pop = usePop();

const title = computed(() => {
    return props.isNew ? $t('%4Y') : $t('%4H');
});

async function save() {
    if (deleting.value || saving.value) {
        return;
    }

    saving.value = true;
    try {
        errors.errorBox = null;
        if (!await errors.validator.validate() || !await companyInput.value?.confirmDifferences()) {
            saving.value = false;
            return;
        }
        await props.saveHandler(patch.value);
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}

async function deleteMe() {
    if (!await CenteredMessage.confirm({
        title: patched.value.name
            ? $t('%ZnT', { name: patched.value.name })
            : $t('%ZmR'),
        confirmText: $t('%55'),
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
