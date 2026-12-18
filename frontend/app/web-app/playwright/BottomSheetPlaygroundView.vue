<template>
    <STView title="Bottom sheet">
        <STButton variant="primary" @click="open">
            Open de bottom sheet
        </STButton>
    </STView>
</template>

<script setup lang="ts">
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';

import BottomSheetPlaygroundSheet from './BottomSheetPlaygroundSheet.vue';

const present = usePresent();

async function open() {
    await present({
        // eslint-disable-next-line stamhoofd/async-component-with-properties -- AsyncComponent needs the app environment
        components: [new ComponentWithProperties(BottomSheetPlaygroundSheet)],
        modalDisplayStyle: 'bottom-sheet',
    });
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/main";
</style>
