<template>
    <SaveView :title="isNew ? $t(`%Rh`) : $t(`%17j`)" :disabled="!hasChanges && !isNew" @save="save" v-on="!isNew && !isSingle ? { delete: deleteMe } : {}">
        <h1 v-if="isNew">
            {{ $t('%UP') }}
        </h1>
        <h1 v-else>
            {{ $t('%17j') }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />
        <STInputBox error-fields="name" :error-box="errors.errorBox" :title="$t(`%1Os`)">
            <input ref="firstInput" v-model="name" class="input" type="text" autocomplete="off" :placeholder="$t(`%Sk`)">
        </STInputBox>

        <PriceInputBox v-model="price" error-fields="price" :error-box="errors.errorBox" :title="$t(`%TQ`)" :min="null" :placeholder="$t(`%2f`)" :validator="errors.validator" />

        <ColorInput v-model="color" :validator="errors.validator" :required="false" :disallowed="['#FFFFFF']" :title="$t('%aUd')" :placeholder="$t('%RW')" />
        <p class="style-description-small">
            {{ $t('%aWv') }}
        </p>

        <STList>
            <STListItem :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="adminOnly" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%UQ') }}
                </h3>
                <p class="style-description-small">
                    {{ $t('Enkel een beheerder kan deze plaatsen selecteren bij het toevoegen van een bestelling, of iemand met een kortingscode die ze bestelbaar maakt.') }}
                </p>
            </STListItem>
        </STList>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { usePop } from '@stamhoofd/browser-navigation';
import { SimpleError } from '@stamhoofd/common-errors';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import ColorInput from '@stamhoofd/components/inputs/ColorInput.vue';
import PriceInputBox from '@stamhoofd/components/inputs/PriceInputBox.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { SeatingPlan, SeatingPlanCategory } from '@stamhoofd/structures';
import { computed } from 'vue';

const props = defineProps<{
    seatingPlan: SeatingPlan;
    isNew: boolean;
    category: SeatingPlanCategory;
    // If we can immediately save this product, then you can create a save handler and pass along the changes.
    saveHandler: ((patch: AutoEncoderPatchType<SeatingPlan>) => void);

}>();

const pop = usePop();
const errors = useErrors();

const { patch: patchSeatingPlan, patched: patchedSeatingPlan, addPatch, hasChanges } = usePatch(props.seatingPlan);

const patchedCategory = computed(() => {
    const c = patchedSeatingPlan.value.categories.find(c => c.id === props.category.id);
    if (c) {
        return c;
    }
    return props.category;
});

const name = computed({
    get: () => patchedCategory.value.name,
    set: (name: string) => {
        addCategoryPatch(SeatingPlanCategory.patch({ name }));
    },
});

const price = computed({
    get: () => patchedCategory.value.price,
    set: (price: number) => {
        addCategoryPatch(SeatingPlanCategory.patch({ price }));
    },
});

const color = computed({
    get: () => patchedCategory.value.color,
    set: (color: string | null) => {
        addCategoryPatch(SeatingPlanCategory.patch({ color }));
    },
});

const adminOnly = computed({
    get: () => patchedCategory.value.adminOnly,
    set: (adminOnly: boolean) => {
        addCategoryPatch(SeatingPlanCategory.patch({ adminOnly }));
    },
});

function addCategoryPatch(patch: AutoEncoderPatchType<SeatingPlanCategory>) {
    const p = SeatingPlan.patch({ id: props.seatingPlan.id });
    p.categories.addPatch(patch.patch({ id: props.category.id }));
    addPatch(p);
}

async function save() {
    errors.errorBox = null;
    if (!name.value.trim()) {
        // Customers see the name next to its color
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'invalid_field',
            field: 'name',
            message: 'Empty name',
            human: $t('%abO'),
        }));
        return;
    }
    if (!await errors.validator.validate()) {
        return;
    }
    props.saveHandler(patchSeatingPlan.value);
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

const isSingle = computed(() => patchedSeatingPlan.value.categories.length <= 1);

async function deleteMe() {
    if (!await CenteredMessage.confirm({
        title: name.value ? $t('%Zn2', { name: name.value }) : $t('Deze categorie verwijderen?'),
        confirmText: $t('%CJ'),
        description: $t('%Zm5'),
        availabilityDelay: 2_000,
    })) {
        return;
    }
    const p = SeatingPlan.patch({});
    p.categories.addDelete(props.category.id);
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
