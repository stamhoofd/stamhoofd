<template>
    <div class="st-view webshop-full-preview-view seating-masterplan-preview-view" data-testid="seating-masterplan-preview">
        <WebshopDevicePreview v-model:device="device">
            <STMessageBox v-if="!seatingPlan.completeMasterplan" variant="warning">
                {{ $t('Niet alle zones staan op de plattegrond. Bestellers zien dit pas als je ze allemaal geplaatst hebt.') }}
            </STMessageBox>
            <!-- Looks like the other previews of the webshop -->
            <div class="webshop-preview-frame" :class="device">
                <SeatingMasterplanBox :key="device" :seating-plan="seatingPlan" :masterplan="seatingPlan.masterplan!" :amount="4" :seats="seats" :set-seats="(s) => seats = s" />
            </div>
            <template #right>
                <STButton v-tooltip="dark ? $t('Lichte modus tonen') : $t('Donkere modus tonen')" variant="icon" :icon="dark ? 'sun' : 'moon'" :label="dark ? $t('Lichte modus tonen') : $t('Donkere modus tonen')" data-testid="preview-theme-button" @click="showTheme(dark ? 'light' : 'dark')" />
                <STButton variant="icon" icon="close" :label="$t('%9b')" data-testid="close-button" @click="dismiss()" />
            </template>
        </WebshopDevicePreview>
    </div>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import SeatingMasterplanBox from '@stamhoofd/components/views/masterplan/SeatingMasterplanBox.vue';
import { useDarkMode } from '@stamhoofd/components/views/masterplan/themeColor.ts';
import type { ReservedSeat, SeatingPlan } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import { onBeforeUnmount, ref, shallowRef } from 'vue';

import WebshopDevicePreview from '../WebshopDevicePreview.vue';

/**
 * How customers choose their seats on the masterplan, on a laptop or smartphone
 */
defineProps<{ seatingPlan: SeatingPlan }>();

const device = ref<'laptop' | 'smartphone'>('laptop');
const seats = shallowRef<ReservedSeat[]>([]);
const dismiss = useDismiss();

// The preview covers the whole screen, so the page itself can change until it closes
const dark = useDarkMode();
const themes = ['light', 'dark'];
const originalThemes = themes.filter(theme => document.body.classList.contains(theme));

function showTheme(...classes: string[]) {
    document.body.classList.remove(...themes);
    document.body.classList.add(...classes);
}

onBeforeUnmount(() => showTheme(...originalThemes));
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables.scss' as *;

.seating-masterplan-preview-view {
    --st-popup-width: 100vw;
    --color-current-background: #{$color-background-shade};
    --color-current-background-shade: #{$color-background-shade-darker};
    height: 100vh;
    background: $color-background-shade;

    > .webshop-device-preview {
        flex-grow: 1;
        min-height: 0;
        height: 100%;
        box-sizing: border-box;
        padding: 0 10px 10px;

        > header {
            padding: 0 10px;
        }

        > .st-message-box {
            margin: 0 0 12px;
        }

        > .webshop-preview-frame {
            --st-horizontal-padding: 15px;
            display: flex;
            flex-direction: column;
            box-sizing: border-box;
            padding: 0 15px;

            > .seating-masterplan-box {
                flex-grow: 1;
                min-height: 0;
                min-width: 0;
                width: 100%;
            }
        }
    }
}
</style>
