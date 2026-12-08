<template>
    <div class="st-view">
        <STNavigationBar :title="title" />
        <main>
            <h1>{{ title }}</h1>
            <p>Gepland vanaf 1 februari.</p>

            <STList>
                <STListItem v-for="member of members" :key="member.name" :selectable="true">
                    <template #left>
                        <span class="icon user" />
                    </template>
                    <h3 class="style-title-list">
                        {{ member.name }}
                    </h3>
                    <p class="style-description-small">
                        {{ member.fields }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>
            <p class="style-description-small">
                En 31 andere leden
            </p>
        </main>
    </div>
</template>

<script lang="ts" setup>
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';

defineProps<{
    title: string;
}>();

const members = [
    { name: 'Emma Peeters', fields: 'Rijksregisternummer' },
    { name: 'Lars Janssens', fields: 'Rijksregisternummer, ook van de ouders' },
    { name: 'Noor Maes', fields: 'Rijksregisternummer' },
];
</script>
