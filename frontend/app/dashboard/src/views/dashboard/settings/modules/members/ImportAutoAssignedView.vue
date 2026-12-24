<template>
    <SaveView :title="title" :action="{ type: 'action', text: $t('%9b') }" @save="() => pop()">
        <h1>{{ title }}</h1>
        <p>{{ description }}</p>

        <STList>
            <STListItem v-for="(member, index) in members" :key="index">
                <h3 class="style-list-title">
                    {{ member.name }}
                </h3>
                <p v-if="member.description" class="style-description-small pre-wrap" v-text="member.description" />
            </STListItem>
        </STList>
    </SaveView>
</template>

<script lang="ts" setup>
import { usePop } from '@stamhoofd/browser-navigation';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';

defineProps<{
    title: string;
    description: string;
    members: { name: string; description?: string }[];
}>();

const pop = usePop();
</script>
