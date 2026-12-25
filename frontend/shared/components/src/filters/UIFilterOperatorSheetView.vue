<template>
    <STMenu :title="bottomSheet ? label : undefined" :label="label" @submit="close">
        <STMenuItem
            v-for="choice of choices"
            :key="choice.id"
            :label="choice.label ?? choice.text"
            check="checkmark"
            :checked="choice.isSelected()"
            @click="choose(choice)"
        />
    </STMenu>
</template>

<script lang="ts" setup>
import { useDismiss, useShow } from '@stamhoofd/browser-navigation';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import { useBottomSheet } from '@stamhoofd/ui/overlays/useBottomSheet.ts';
import { Formatter } from '@stamhoofd/utility';
import { nextTick } from 'vue';
import type { StyledDescriptionChoice, UIFilter, UIFilterSheetHandlers } from './UIFilter';
import { getOperatorChoices } from './UIFilter';

/**
 * The operators of a filter, opened from the operator of its pill. Choosing one saves the filter and closes the menu.
 */
const props = defineProps<{
    filter: UIFilter;
} & UIFilterSheetHandlers>();

const dismiss = useDismiss();
const bottomSheet = useBottomSheet();
const show = useShow();
const label = Formatter.capitalizeFirstLetter(props.filter.builder.name);
const choices = getOperatorChoices(props.filter);

async function choose(choice: StyledDescriptionChoice) {
    // The actions of the choices change the filter they belong to, so take the same choice of a copy
    const edited = props.filter.clone();
    getOperatorChoices(edited).find(c => c.id === choice.id)?.action();

    // An operator that needs a value the filter does not have yet, such as “bevat” on an empty text filter, opens the editor with that operator
    const editor = keepsOperator(edited, choice) ? null : edited.getSheetComponent({ saveHandler: props.saveHandler, deleteHandler: props.deleteHandler });
    if (editor) {
        await show({ components: [editor] });
        return;
    }
    props.saveHandler(edited);
    await close();
}

/**
 * Whether the filter still has the operator once it is saved. Saving drops a text filter that contains nothing, and turns “is” nothing into “is leeg”.
 */
function keepsOperator(filter: UIFilter, choice: StyledDescriptionChoice) {
    const saved = filter.clone().flatten();
    return !!saved && !!getOperatorChoices(saved).find(c => c.id === choice.id)?.isSelected();
}

async function close() {
    await nextTick();
    await dismiss({ force: true });
}
</script>
