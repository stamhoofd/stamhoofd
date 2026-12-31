<template>
    <STListItem v-long-press="(e: TouchEvent | MouseEvent) => showContextMenu(e)" :selectable="true" class="right-stack" @click="editCategory()" @contextmenu.prevent="showContextMenu">
        <h2 class="style-title-list">
            {{ category.name.fallback($t('%CL')) }}
        </h2>

        <p v-if="!category.productIds.length" class="style-description">
            {{ $t('%Rs') }}
        </p>
        <p v-else-if="category.productIds.length === 1" class="style-description">
            {{ $t('%Rt') }}
        </p>
        <p v-else class="style-description">
            {{ category.productIds.length }} {{ $t('%Ru') }}
        </p>

        <template #right>
            <STButton v-tooltip="$t('%GZ')" variant="icon" icon="more" class="gray hide-smartphone" :label="$t('%GZ')" @click.stop.prevent="showContextMenuAtButton" />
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
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu.ts';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import type { Category } from '@stamhoofd/structures';
import { PrivateWebshop } from '@stamhoofd/structures';

const props = defineProps<{ category: Category; webshop: PrivateWebshop }>();
const present = usePresent();
const emits = defineEmits<{ (e: 'patch', patch: AutoEncoderPatchType<PrivateWebshop>): void; (e: 'move-up'): void; (e: 'move-down'): void; (e: 'delete'): void }>();

function editCategory() {
    present(AsyncComponent(() => import('./EditCategoryView.vue'), {
        category: props.category,
        webshop: props.webshop,
        isNew: false,
        saveHandler: (patch: AutoEncoderPatchType<PrivateWebshop>) => {
            // This same patch could also patch products ;)
            emits('patch', patch);

            // TODO: if webshop is saveable: also save it. But maybe that should not happen here but in a special type of emit?
        } }).setDisplayStyle('popup')).catch(reportCaughtException('browser.navigation.present'));
}

function moveUp() {
    emits('move-up');
}

function moveDown() {
    emits('move-down');
}

async function onDelete(keepArticles = false) {
    const name = props.category.name.fallback($t('%CL'));
    if (!(await CenteredMessage.confirm({
        title: keepArticles ? $t('%Zm4', { name }) : $t('‘{name}’ en artikels verwijderen?', { name }),
        confirmText: $t('%CJ'),
        description: $t('%Zm5'),
        availabilityDelay: 2_000,
    }))) {
        return;
    }
    const p = PrivateWebshop.patch({ id: props.webshop.id });
    p.categories.addDelete(props.category.id);

    if (!keepArticles) {
        for (const id of props.category.productIds) {
            p.products.addDelete(id);
        }
    }

    emits('patch', p);
}

function showContextMenu(event: TouchEvent | MouseEvent | undefined) {
    showContextMenuAt({ clickEvent: event });
}

function showContextMenuAtButton(event: MouseEvent) {
    showContextMenuAt({ button: event.currentTarget as HTMLElement });
}

function showContextMenuAt(position: { clickEvent?: TouchEvent | MouseEvent; button?: HTMLElement }) {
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
            ...(props.webshop.categories.length === 1
                ? [
                        new ContextMenuItem({
                            name: $t('%a7T'),
                            action: () => {
                                onDelete(true).catch(reportCaughtException('browser.dashboard.category_row'));
                                return true;
                            },
                        }),
                    ]
                : []),
            new ContextMenuItem({
                name: $t('%CJ'),
                destructive: true,
                icon: 'trash',
                action: () => {
                    onDelete(false).catch(reportCaughtException('browser.dashboard.category_row'));
                    return true;
                },
            }),
        ],
    ]);
    menu.show(position).catch(reportCaughtException('browser.navigation.context_menu'));
}
</script>
