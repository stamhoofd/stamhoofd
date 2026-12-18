<template>
    <STView title="Leeftijdsgroep">
        <STList>
            <STCheckboxListItem v-for="group of groups" :key="group" v-model="selected[group]" :title="group" />
        </STList>
        <STButton variant="secondary" @click="showDetail">
            Kies de groepsleiding
        </STButton>
        <STInput v-model="otherGroup" label="Andere groep" placeholder="Andere groep" />
    </STView>
</template>

<script setup lang="ts">
import { ComponentWithProperties, useShow } from '@stamhoofd/browser-navigation';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import { reactive, ref } from 'vue';

import BottomSheetPlaygroundDetail from './BottomSheetPlaygroundDetail.vue';

// Long enough to scroll inside the sheet on a phone
const groups = [
    'Kapoenen', 'Welpen', 'Jonggivers', 'Givers', 'Jins', 'Akabe', 'Leiding', 'Oudleiding', 'Groepsleiding', 'Vrienden',
    'Ouders', 'Sympathisanten', 'Kookploeg', 'Materiaalmeesters', 'Kampteam', 'Bestuur', 'Vrijwilligers', 'Barploeg',
    'Verhuur', 'Webteam',
];
const selected = reactive<Record<string, boolean>>({});
const otherGroup = ref('');
const show = useShow();

async function showDetail() {
    // eslint-disable-next-line stamhoofd/async-component-with-properties -- AsyncComponent needs the app environment
    await show(new ComponentWithProperties(BottomSheetPlaygroundDetail));
}
</script>
