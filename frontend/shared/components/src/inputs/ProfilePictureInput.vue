<template>
    <STInputBox :title="compact ? undefined : $t('%aTJ')" :error-box="null">
        <ProfilePictureButton v-slot="{ hoverIcon, loading }" :image="model" :save="save" :validator="validator" menu class="profile-picture-input" :class="{ compact }" data-testid="profile-picture-input">
            <STThumbnail
                :src="model?.getPathForSize(92, 92)"
                icon="camera"
                icon-size="large"
                variant="gray"
                radius="circle"
                size="large"
                :hover-icon="hoverIcon"
                :loading="loading"
                :badge="model && isTouch ? hoverIcon : undefined"
                badge-variant="gray"
                badge-size="medium"
            />
        </ProfilePictureButton>
    </STInputBox>
</template>

<script setup lang="ts">
import type { Image } from '@stamhoofd/structures';
import { useCoarsePointer } from '@stamhoofd/ui/hooks/useCoarsePointer.ts';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import type { Validator } from '../errors/Validator';
import ProfilePictureButton from '../images/ProfilePictureButton.vue';
import STInputBox from './STInputBox.vue';

defineProps<{
    /** Without a label, and as high as one input with its label: for a picture before the input of the name */
    compact?: boolean;
    validator?: Validator | null;
}>();

const model = defineModel<Image | null>({ default: null });
// A touch screen has no hover to show that the picture is a button
const isTouch = useCoarsePointer();

function save(image: Image | null) {
    model.value = image;
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.profile-picture-input {
    // The size of a large STThumbnail: as high as the two inputs for the name beside it
    --block-width: calc(2 * #{$input-height} + 6px);

    &.compact {
        --block-width: calc(#{$input-height} + 24px);
    }
}
</style>
