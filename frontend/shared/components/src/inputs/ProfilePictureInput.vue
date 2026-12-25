<template>
    <STInputBox :title="$t('Profielfoto')" :error-box="null">
        <ProfilePictureButton v-slot="{ hoverIcon, loading }" :image="model" :save="save" :validator="validator" menu class="profile-picture-input" data-testid="profile-picture-input">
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
}
</style>
