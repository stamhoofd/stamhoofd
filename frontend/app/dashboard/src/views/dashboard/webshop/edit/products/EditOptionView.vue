<template>
    <SaveView :title="isNew ? $t(`%u8`) : $t('%14g')" :disabled="!hasChanges && !isNew" @save="save">
        <h1 v-if="isNew">
            {{ $t('%u8') }}
        </h1>
        <h1 v-else>
            {{ $t('%14g') }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />
        <STInputBox error-fields="name" :error-box="errors.errorBox" :title="$t(`%1Os`)">
            <input v-model="name" v-autofocus="isNew" class="input" type="text" autocomplete="off" :placeholder="$t(`%Sk`)">
        </STInputBox>

        <PriceInputBox v-model="price" error-fields="price" :error-box="errors.errorBox" :title="$t(`%TQ`)" :validator="errors.validator" :min="null" :placeholder="$t(`%2f`)" />

        <STList>
            <STListItem :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="useStock" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%TN', {stock: usedStock.toString()}) }}
                </h3>

                <p v-if="useStock" class="style-description-small">
                    {{ $t('%TO') }}
                </p>

                <div v-if="useStock" class="split-inputs option" @click.stop.prevent>
                    <NumberInputBox v-model="stock" title="" error-fields="stock" :error-box="errors.errorBox" :validator="errors.validator" />
                </div>
            </STListItem>
        </STList>

        <div v-if="!isNew && !isSingle" class="container">
            <hr>
            <h2>
                {{ $t('%TP') }}
            </h2>

            <button class="button secundary danger" type="button" @click="deleteMe">
                <span class="icon trash" />
                <span>{{ $t('%CJ') }}</span>
            </button>
        </div>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { usePop } from '@stamhoofd/browser-navigation';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import NumberInputBox from '@stamhoofd/components/inputs/NumberInputBox.vue';
import PriceInputBox from '@stamhoofd/components/inputs/PriceInputBox.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Option, OptionMenu } from '@stamhoofd/structures';
import { computed } from 'vue';

const errors = useErrors();
const props = defineProps<{
    optionMenu: OptionMenu;
    isNew: boolean;
    option: Option;
    // If we can immediately save this product, then you can create a save handler and pass along the changes.
    saveHandler: ((patch: AutoEncoderPatchType<OptionMenu>) => void);
}>();

const pop = usePop();

const { patched, patch, hasChanges, addPatch } = usePatch(props.optionMenu);

const patchedOption = computed(() => {
    const c = patched.value.options.find(c => c.id === props.option.id);
    if (c) {
        return c;
    }
    return props.option;
});

const name = computed({
    get: () => patchedOption.value.name,
    set: (name: string) => {
        addOptionPatch(Option.patch({ name }));
    },
});

const price = computed({
    get: () => patchedOption.value.price,
    set: (price: number) => {
        addOptionPatch(Option.patch({ price }));
    },
});

const useStock = computed({
    get: () => patchedOption.value.stock !== null,
    set: (useStock: boolean) => {
        addOptionPatch(Option.patch({ stock: useStock ? (patchedOption.value.stock ?? patchedOption.value.stock ?? (patchedOption.value.usedStock || 10)) : null }));
    },
});

const stock = computed({
    get: () => patchedOption.value.stock,
    set: (stock: number | null) => {
        addOptionPatch(Option.patch({ stock }));
    },
});

const usedStock = computed(() => patchedOption.value.usedStock);

function addOptionPatch(patch: AutoEncoderPatchType<Option>) {
    const p = OptionMenu.patch({ id: props.optionMenu.id });
    p.options.addPatch(Option.patch(Object.assign({}, patch, { id: props.option.id })));
    addPatch(p);
}

async function save() {
    if (name.value.trim().length === 0) {
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'invalid_field',
            message: 'Name is empty',
            human: $t('%11M'),
            field: 'name',
        }));
        return;
    }
    if (!await errors.validator.validate()) {
        return;
    }
    props.saveHandler(patch.value);
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

const isSingle = computed(() => patched.value.options.length <= 1);

async function deleteMe() {
    if (!await CenteredMessage.confirm({
        title: name.value ? $t('%Zn2', { name: name.value }) : $t('Deze keuze verwijderen?'),
        confirmText: $t('%CJ'),
        description: $t('%6E'),
        availabilityDelay: 2_000,
    })) {
        return;
    }
    const p = OptionMenu.patch({});
    p.options.addDelete(props.option.id);
    props.saveHandler(p);
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

async function shouldNavigateAway() {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
}

defineExpose({
    shouldNavigateAway,
});
</script>
