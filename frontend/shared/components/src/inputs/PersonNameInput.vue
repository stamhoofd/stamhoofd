<template>
    <div :class="{ 'with-picture': picture !== undefined }">
        <ProfilePictureInput v-if="picture !== undefined" v-model="picture" class="picture" :validator="validator" />
        <STInputBox class="name" error-fields="firstName,lastName" :error-box="errorBox" :title="title">
            <div :class="picture !== undefined ? 'names' : 'input-group'">
                <div>
                    <STInput v-model="firstName" data-testid="first-name-input" autocomplete="given-name" :disabled="disabled" :placeholder="$t(`%1MT`)" />
                </div>
                <div>
                    <STInput v-model="lastName" data-testid="last-name-input" autocomplete="family-name" :disabled="disabled" :placeholder="$t(`%1MU`)" />
                </div>
            </div>
        </STInputBox>
    </div>
    <p v-if="picture !== undefined && pictureDescription" class="style-description-small picture-description">
        {{ pictureDescription }}
    </p>
</template>

<script setup lang="ts">
import type { Image } from '@stamhoofd/structures';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import type { ErrorBox } from '../errors/ErrorBox';
import type { Validator } from '../errors/Validator';
import ProfilePictureInput from './ProfilePictureInput.vue';
import STInputBox from './STInputBox.vue';

defineProps<{
    title: string;
    errorBox?: ErrorBox | null;
    /** Only for the names */
    disabled?: boolean;
    validator?: Validator | null;
    /** Who sees the picture */
    pictureDescription?: string;
}>();

const firstName = defineModel<string>('firstName', { required: true });
const lastName = defineModel<string>('lastName', { required: true });
/** Undefined hides the picture */
const picture = defineModel<Image | null>('picture');
</script>

<style lang="scss" scoped>
.with-picture {
    display: flex;
    gap: 15px;
    // The width of one field
    max-width: 315px;

    @media (max-width: 500px) {
        max-width: none;
    }

    > .picture {
        flex: none;
    }

    > .name {
        flex: 1;
        min-width: 0;
    }
}

// The same room as a description below an STInputBox
.picture-description {
    margin-top: -5px;
    padding-bottom: 15px;
}

// Below each other, because two fields next to a picture are too narrow for most names
.names {
    display: flex;
    flex-direction: column;
    gap: 10px;
}
</style>
