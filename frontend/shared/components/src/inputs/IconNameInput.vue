<template>
    <div class="icon-name-input">
        <IconInput v-model="icon" v-model:color="color" :default-look="defaultLook" :validator="validator" />
        <STInputBox v-slot="{ id, describedBy }" class="name" :title="$t('%1Os')" error-fields="name" :error-box="errorBox">
            <STInput :id="id" v-model="name" :aria-describedby="describedBy" autocomplete="off" :placeholder="placeholder" data-testid="name-input" />
        </STInputBox>
    </div>
</template>

<script setup lang="ts">
import type { CustomIcon } from '@stamhoofd/structures/files/CustomIcon.js';
import type { PickedIcon } from '@stamhoofd/ui/inputs/PickedIcon.ts';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import type { ErrorBox } from '../errors/ErrorBox';
import type { Validator } from '../errors/Validator';
import IconInput from './IconInput.vue';
import STInputBox from './STInputBox.vue';

/** The name of something with its icon next to it. */
defineProps<{
    errorBox: ErrorBox | null;
    validator: Validator;
    /** See IconInput */
    defaultLook: { icon: PickedIcon; color: string };
    placeholder?: string;
}>();

const name = defineModel<string>('name', { required: true });
const icon = defineModel<CustomIcon | null>('icon', { required: true });
const color = defineModel<string | null>('color', { required: true });
</script>

<style lang="scss" scoped>
.icon-name-input {
    display: flex;
    gap: 15px;

    > .name {
        flex: 1;
        min-width: 0;
    }
}
</style>
