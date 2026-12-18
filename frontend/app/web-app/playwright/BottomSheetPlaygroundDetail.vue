<template>
    <STView title="Groepsleiding">
        <STList>
            <STCheckboxListItem v-for="person of people" :key="person" v-model="selected[person]" :title="person" />
        </STList>
        <STButton variant="secondary" @click="pop()">
            Terug
        </STButton>
    </STView>
</template>

<script setup lang="ts">
import { usePop } from '@stamhoofd/browser-navigation';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import { reactive } from 'vue';

// Shorter than the first view, so the sheet changes its height during a push and a pop
const people = ['Groepsleider', 'Adjunct', 'Penningmeester'];
const selected = reactive<Record<string, boolean>>({});
const pop = usePop();
</script>
