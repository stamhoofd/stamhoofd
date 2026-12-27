<template>
    <!-- Too narrow for an error: that shows above the form or in a toast -->
    <STInputBox v-slot="{ id }" :title="$t('Icoon')" :error-box="null">
        <STIconPicker :id="id" v-model="picked" v-model:color="pickedColor" :label="$t('Icoon')" :loading="uploading" :disabled="uploading" :load-more-icons="loadMaterialIcons" data-testid="icon-picker" @upload="uploadImage" />
    </STInputBox>
</template>

<script setup lang="ts">
import { SimpleError } from '@stamhoofd/common-errors';
import { ResolutionFit, ResolutionRequest } from '@stamhoofd/structures';
import { CustomIcon } from '@stamhoofd/structures/files/CustomIcon.js';
import type { PickedIcon } from '@stamhoofd/ui/inputs/PickedIcon.ts';
import STIconPicker from '@stamhoofd/ui/inputs/STIconPicker.vue';
import { computed, ref } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import { reportBrowserException } from '../errors/reportCaughtException';
import { useValidation } from '../errors/useValidation';
import type { Validator } from '../errors/Validator';
import { useImageUpload } from '../hooks/useImageUpload';
import { getPickedIcon } from '../icons/getPickedIcon';
import { loadMaterialIcons } from '../icons/loadMaterialIcons';
import { useImageErrorToast } from '../images/useImageErrorToast';
import STInputBox from './STInputBox.vue';

/** STIconPicker that uploads an own image, and also finds the Material icons. */
const props = defineProps<{
    /** The validator of the form that saves the icon */
    validator: Validator;
    /** Shown as long as nothing is chosen */
    defaultLook: { icon: PickedIcon; color: string };
}>();

const model = defineModel<CustomIcon | null>({ required: true });
const color = defineModel<string | null>('color', { required: true });

const { upload, uploading } = useImageUpload({
    resolutions: () => [ResolutionRequest.create({ width: 144, height: 144, fit: ResolutionFit.Cover })],
});
const errorBox = ref<ErrorBox | null>(null);
useImageErrorToast(errorBox);

const picked = computed<PickedIcon | null>({
    get: () => getPickedIcon(model.value) ?? props.defaultLook.icon,
    set: (icon) => {
        // An own image is already saved in the model
        if (icon && !('src' in icon)) {
            model.value = CustomIcon.create('svg' in icon ? { svg: icon.svg } : { name: icon.icon });
        }
    },
});

const pickedColor = computed<string | null>({
    get: () => color.value ?? props.defaultLook.color,
    set: (value) => {
        color.value = value;
    },
});

async function uploadImage(file: File) {
    try {
        model.value = CustomIcon.create({ image: await upload(file) });
    } catch (e) {
        reportBrowserException('browser.components.icon_input', e);
        errorBox.value = new ErrorBox(e);
    }
}

// Saving would close the view, which cancels the upload
useValidation(props.validator, () => {
    if (uploading.value) {
        errorBox.value = new ErrorBox(new SimpleError({
            code: 'uploading',
            message: 'Image is still uploading',
            human: $t('%aQ7'),
        }));
        return false;
    }
    return true;
});
</script>
