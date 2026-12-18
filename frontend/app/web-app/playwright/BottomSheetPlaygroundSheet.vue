<template>
    <STView title="Leeftijdsgroep">
        <STList>
            <STCheckboxListItem v-for="group of groups" :key="group" v-model="selected[group]" :title="group" />
        </STList>
        <STInput v-model="otherGroup" label="Andere groep" placeholder="Andere groep" />
    </STView>
</template>

<script setup lang="ts">
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import { reactive, ref } from 'vue';

// Long enough to scroll inside the sheet on a phone
const groups = [
    'Kapoenen', 'Welpen', 'Jonggivers', 'Givers', 'Jins', 'Akabe', 'Leiding', 'Oudleiding', 'Groepsleiding', 'Vrienden',
    'Ouders', 'Sympathisanten', 'Kookploeg', 'Materiaalmeesters', 'Kampteam', 'Bestuur', 'Vrijwilligers', 'Barploeg',
    'Verhuur', 'Webteam',
];
const selected = reactive<Record<string, boolean>>({});
const otherGroup = ref('');
</script>
