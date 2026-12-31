<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" @save="save" v-on="!isNew && deleteHandler ? {delete: doDelete} : {}">
        <h1>
            {{ title }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox :title="$t(`%1Os`)">
            <input v-model="name" class="input" type="text" autocomplete="off" :placeholder="$t(`%IK`)">
        </STInputBox>

        <STInputBox error-fields="privacyPolicyUrl" :error-box="errors.errorBox" :title="$t(`%IL`)">
            <input v-model="url" class="input" type="url" :placeholder="$t('%5y')">
        </STInputBox>

        <UploadFileButton accept="application/pdf" :text="$t(`%F`)" @change="url = $event.getPublicPath()" />

        <Checkbox v-model="enableAtSignup" class="long-text">
            {{ $t('%IG') }}
        </Checkbox>

        <template v-if="enableAtSignup">
            <Checkbox v-model="checkbox" class="long-text">
                {{ $t('%IH') }}
            </Checkbox>
            <p class="style-description-small">
                {{ $t('%II') }}
            </p>

            <TWYSIWYGTextInput v-model="richText" :title="$t(`%IM`)" :placeholder="$t(`%IN`)" error-fields="richText" :error-box="errors.errorBox" :validator="errors.validator" class="max" />
            <p class="style-description-small">
                {{ $t('%IJ') }}
            </p>
        </template>
    </SaveView>
</template>

<script setup lang="ts">
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { usePop } from '@stamhoofd/browser-navigation';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import UploadFileButton from '@stamhoofd/components/inputs/UploadFileButton.vue';
import TWYSIWYGTextInput from '@stamhoofd/components/inputs/TWYSIWYGTextInput.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import type { PlatformPolicy } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { computed, ref } from 'vue';

const errors = useErrors();
const saving = ref(false);
const deleting = ref(false);

const props = defineProps<{
    policy: PlatformPolicy;
    isNew: boolean;
    saveHandler: (p: AutoEncoderPatchType<PlatformPolicy>) => Promise<void>;
    deleteHandler: (() => Promise<void>) | null;
}>();
const title = computed(() => props.isNew ? $t('%IO') : $t('%IP'));
const pop = usePop();

const { patched, addPatch, hasChanges, patch } = usePatch(props.policy);

const save = async () => {
    if (saving.value || deleting.value) {
        return;
    }
    saving.value = true;
    errors.errorBox = null;
    try {
        if (name.value.length === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: $t('%56'),
                field: 'name',
            });
        }

        if (!await errors.validator.validate()) {
            saving.value = false;
            return;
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
        title: $t('%Zn2', { name: props.policy.name }),
        confirmText: $t('%CJ'),
        description: $t('%Zmc'),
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

const name = computed({
    get: () => patched.value.name,
    set: name => addPatch({ name }),
});

const url = computed({
    get: () => patched.value.url,
    set: url => addPatch({ url }),
});

const richText = computed({
    get: () => patched.value.richText,
    set: richText => addPatch({ richText: TranslatedRichText.createPatch(patched.value.richText, richText) }),
});

const checkbox = computed({
    get: () => patched.value.checkbox,
    set: checkbox => addPatch({ checkbox }),
});

const enableAtSignup = computed({
    get: () => patched.value.enableAtSignup,
    set: enableAtSignup => addPatch({ enableAtSignup }),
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
