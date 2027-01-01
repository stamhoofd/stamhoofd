<template>
    <div ref="root" class="container">
        <hr>
        <h2 class="style-with-button">
            <div @contextmenu.prevent="showContextMenu">
                {{ optionMenu.name.fallback($t('%CL')) }}
                <span class="style-tag inline-first">{{ 'Keuzemenu' }}</span>
            </div>
            <div>
                <button class="button icon edit" type="button" @click="editOptionMenu" />
                <button class="button icon add" type="button" @click="addOption" />
            </div>
        </h2>

        <OptionMenuOptions :option-menu="optionMenu" @patch="addOptionMenuPatch" />
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { VersionBox } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useIsMac } from '@stamhoofd/components/hooks/useIsMac.ts';
import { Option, OptionMenu, Product, Version } from '@stamhoofd/structures';

import { ref, watch } from 'vue';

import OptionMenuOptions from './OptionMenuOptions.vue';

const props = defineProps<{
    optionMenu: OptionMenu;
    product: Product;
}>();

const emits = defineEmits<{ (e: 'patch', patch: AutoEncoderPatchType<Product>): void }>();

const isMac = useIsMac();
const present = usePresent();

const root = ref<HTMLElement | null>(null);

watch(root, (value) => {
    if (value) {
        value.addEventListener('copy', (event) => {
            try {
                (event as any).clipboardData.setData('text/plain', props.optionMenu.name.fallback($t('%CL')));
                (event as any).clipboardData.setData('web stamhoofd/webshop-option-menu', JSON.stringify(new VersionBox(props.optionMenu).encode({ version: Version })));
                event.preventDefault();
            } catch (e) {
                console.error(e);
            }
        });
    }
});

function showContextMenu(event: MouseEvent) {
    const clipboardSupported = !!navigator.clipboard && !!window.ClipboardItem;
    const menu = new ContextMenu([
        [
            ...(clipboardSupported
                ? [new ContextMenuItem({
                        name: $t('%R7'),
                        icon: 'copy',
                        action: () => {
                            const blob = new Blob([
                                JSON.stringify(new VersionBox(props.optionMenu).encode({ version: Version })),
                            ], { type: 'web stamhoofd/webshop-option-menu' });
                            navigator.clipboard.write(
                                [
                                    new ClipboardItem({
                                        ['web stamhoofd/webshop-option-menu']: blob,
                                    }),
                                ],
                            ).then(() => {
                                new Toast(isMac ? $t('%a1L') : $t('%a4G'), 'copy').show();
                            }).catch(console.error);
                            return true;
                        },
                    })]
                : []),
            new ContextMenuItem({
                name: $t('%CJ'),
                destructive: true,
                icon: 'trash',
                action: () => {
                    doDelete();
                    return true;
                },
            }),
        ],
    ]);
    menu.show({ clickEvent: event }).catch(reportCaughtException('browser.navigation.context_menu'));
}

function addOption() {
    const option = Option.create({});
    const p = OptionMenu.patch({ id: props.optionMenu.id });
    p.options.addPut(option);

    present(AsyncComponent(() => import('./EditOptionView.vue'), { optionMenu: props.optionMenu.patch(p), option, isNew: true, saveHandler: (patch: AutoEncoderPatchType<OptionMenu>) => {
        // Merge both patches
        const product = Product.patch({ id: props.product.id });
        product.optionMenus.addPatch(p.patch(patch));
        emits('patch', product);

        // TODO: if webshop is saveable: also save it. But maybe that should not happen here but in a special type of emit?
    } }).setDisplayStyle('sheet')).catch(reportCaughtException('browser.navigation.present'));
}

function editOptionMenu() {
    present(AsyncComponent(() => import('./EditOptionMenuView.vue'), {
        product: props.product,
        optionMenu: props.optionMenu,
        isNew: false,
        saveHandler: (patch: AutoEncoderPatchType<Product>) => {
            emits('patch', patch);
            // TODO: if webshop is saveable: also save it. But maybe that should not happen here but in a special type of emit?
        } }).setDisplayStyle('popup')).catch(reportCaughtException('browser.navigation.present'));
}

function addOptionMenuPatch(patch: AutoEncoderPatchType<OptionMenu>) {
    const p = Product.patch({ id: props.product.id });
    p.optionMenus.addPatch(OptionMenu.patch(Object.assign({}, patch, { id: props.optionMenu.id })));
    addPatch(p);
}

function doDelete() {
    const p = Product.patch({ id: props.product.id });
    p.optionMenus.addDelete(props.optionMenu.id);
    addPatch(p);
}

function addPatch(patch: AutoEncoderPatchType<Product>) {
    emits('patch', patch);
}
</script>
