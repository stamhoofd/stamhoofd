<template>
    <STListItem v-long-press="(e: MouseEvent) => showContextMenu(e)" :selectable="true" class="right-price right-stack" @click="editOption()" @contextmenu.prevent="showContextMenu">
        <template #left>
            <Radio v-if="!optionMenu.multipleChoice" :model-value="isFirst && optionMenu.autoSelectFirst" :value="true" :disabled="true" />
            <Checkbox v-else :disabled="true" />
        </template>

        <h3 class="style-title-list">
            {{ option.name.fallback($t('%CL')) }}
        </h3>
        <p v-if="option.isSoldOut" class="style-description-small">
            {{ $t('%12p') }}
        </p>
        <p v-else-if="option.stock" class="style-description-small">
            {{ $t('%U3', {stock: pluralText(option.remainingStock ?? 0, $t('%12Q'), $t('%12S'))}) }}
        </p>

        <template #right>
            <span>{{ formatPriceChange(option.price) }}</span>
            <span class="button icon drag gray" @click.stop @contextmenu.stop />
            <span class="icon arrow-right-small gray" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu.ts';
import Radio from '@stamhoofd/components/inputs/Radio.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import type { Option } from '@stamhoofd/structures';
import { OptionMenu } from '@stamhoofd/structures';

import { computed } from 'vue';

const props = defineProps<{
    optionMenu: OptionMenu;
    option: Option;
}>();

const emits = defineEmits<{ (e: 'patch', patch: AutoEncoderPatchType<OptionMenu>): void; (e: 'move-up'): void; (e: 'move-down'): void }>();
const present = usePresent();

const isFirst = computed(() => props.optionMenu.options[0].id === props.option.id);

function editOption() {
    present(AsyncComponent(() => import('./EditOptionView.vue'), { option: props.option, optionMenu: props.optionMenu, isNew: false, saveHandler: (patch: AutoEncoderPatchType<OptionMenu>) => {
        emits('patch', patch);

        // TODO: if webshop is saveable: also save it. But maybe that should not happen here but in a special type of emit?
    } }).setDisplayStyle('sheet')).catch(reportCaughtException('browser.navigation.present'));
}

function moveUp() {
    emits('move-up');
}

function moveDown() {
    emits('move-down');
}

async function doDelete() {
    if (!(await CenteredMessage.confirm({
        title: props.option.name.length ? $t('%Zn2', { name: props.option.name }) : $t('Deze keuze verwijderen?'),
        confirmText: $t('%CJ'),
        description: $t('%6E'),
        availabilityDelay: 2_000,
    }))) {
        return;
    }
    const p = OptionMenu.patch({ id: props.optionMenu.id });
    p.options.addDelete(props.option.id);
    emits('patch', p);
}

function showContextMenu(event: MouseEvent) {
    const menu = new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('%11f'),
                icon: 'arrow-up',
                action: () => {
                    moveUp();
                    return true;
                },
            }),
            new ContextMenuItem({
                name: $t('%11g'),
                icon: 'arrow-down',
                action: () => {
                    moveDown();
                    return true;
                },
            }),
        ],
        [
            new ContextMenuItem({
                name: $t('%CJ'),
                destructive: true,
                icon: 'trash',
                disabled: props.optionMenu.options.length <= 1,
                action: () => {
                    doDelete().catch(reportCaughtException('browser.dashboard.option_row'));
                    return true;
                },
            }),
        ],
    ]);
    menu.show({ clickEvent: event }).catch(reportCaughtException('browser.navigation.context_menu'));
}
</script>
