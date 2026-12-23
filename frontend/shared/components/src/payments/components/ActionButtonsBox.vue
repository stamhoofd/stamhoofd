<template>
    <template v-if="enabledActions.length">
        <template v-if="title">
            <hr>
            <h2>{{ title }}</h2>
        </template>

        <STList>
            <STListItem v-for="(action, index) in enabledActions" :key="index" :selectable="true" :class="action.listItemClass" :data-testid="action.testId" @click="action.action">
                <template #left>
                    <!-- Without a variant, the badge has the dark primary color of the icon -->
                    <STThumbnail size="large" :icon="action.icon" :variant="action.iconClass" :badge="action.asideIcon?.split(' ')[0]" :badge-variant="action.iconClass === 'primary' ? undefined : action.iconClass" />
                </template>

                <h3 class="style-title-list">
                    {{ action.name }}
                </h3>
                <p v-if="action.description" class="style-description-small">
                    {{ action.description }}
                </p>

                <template #right>
                    <span class="icon arrow-right-small gray" />
                </template>
            </STListItem>
        </STList>
    </template>
</template>

<script lang="ts">
export interface ActionButton {
    /** Title of the action */
    name: string;
    /** Optional description shown below the title */
    description?: string;
    /** Main icon of the thumbnail */
    icon: string;
    /** Color of the thumbnail */
    iconClass?: 'primary' | 'success' | 'error';
    /** Small icon in the corner of the thumbnail. Legacy style classes after the name (e.g. 'undo small') are ignored. */
    asideIcon?: string;
    /** Optional extra class(es) applied to the list item (e.g. 'theme-error', 'left-center') */
    listItemClass?: string;
    /** Optional data-testid for the list item */
    testId?: string;
    /** Whether the action should be shown. Disabled actions are not rendered. */
    enabled: boolean;
    action: () => void | Promise<void>;
}
</script>

<script lang="ts" setup>
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import { computed } from 'vue';

const props = withDefaults(defineProps<{
    /** Optional section title. When omitted, no title or separator is rendered. */
    title?: string;
    actions: ActionButton[];
}>(), {
    title: '',
});

const enabledActions = computed(() => props.actions.filter(action => action.enabled));
</script>
