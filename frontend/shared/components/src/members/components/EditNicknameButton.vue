<template>
    <STButton v-if="nickname" class="edit-nickname-button" variant="icon" size="tiny" icon="edit" :label="editText" data-testid="edit-nickname-button" @click="edit" />
</template>

<script setup lang="ts">
import { useMemberNickname } from '#members/hooks/useMemberNickname.ts';
import type { PlatformMember } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';

/** The pencil after the nickname in the title of a member. With a mouse it only shows while the title is hovered. */
const props = defineProps<{
    member: PlatformMember;
}>();

const { nickname, editText, edit } = useMemberNickname(() => props.member);
</script>

<style lang="scss" scoped>
@media (hover: hover) {
    .edit-nickname-button {
        opacity: 0;
        transition: opacity 0.2s;

        &:focus-visible {
            opacity: 1;
        }
    }

    :hover > .edit-nickname-button {
        opacity: 1;
    }
}
</style>
