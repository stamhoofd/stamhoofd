<template>
    <div class="product-location-input">
        <TInput v-model="name" error-fields="name" :error-box="errors.errorBox" :title="$t(`%T2`)" :placeholder="$t(`%U5`)" />
        <AddressInput v-model="address" :validator="validator" :required="false" :title="$t(`%U6`)" />
    </div>
</template>

<script lang="ts" setup>
import { TranslatedString } from '@stamhoofd/structures';
import TInput from '@stamhoofd/components/inputs/TInput.vue';
import { SimpleError } from '@stamhoofd/common-errors';
import AddressInput from '@stamhoofd/components/inputs/AddressInput.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useValidation } from '@stamhoofd/components/errors/useValidation.ts';
import type { Validator } from '@stamhoofd/components/errors/Validator.ts';
import type { Address, ProductLocation } from '@stamhoofd/structures';
import { computed } from 'vue';

const props = defineProps<{
    // Assign a validator if you want to offload the validation to components
    validator: Validator | null;
}>();

const errors = useErrors({ validator: props.validator });
const model = defineModel<ProductLocation | null>({ default: null });

useValidation(errors.validator, () => isValid());

const name = computed({
    get: () => model.value?.name ?? TranslatedString.create(),
    set: (name: TranslatedString) => {
        if (model.value) {
            model.value = model.value.patch({ name });
        }
    },
});

const address = computed({
    get: () => model.value?.address ?? null,
    set: (address: Address | null) => {
        if (model.value) {
            model.value = model.value.patch({ address });
        }
    },
});

async function isValid(): Promise<boolean> {
    await Promise.resolve();
    if (!name.value.hasMinimumLength(2)) {
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'invalid_field',
            field: 'name',
            message: $t('%a6F'),
        }));
        return false;
    }

    return true;
}
</script>
