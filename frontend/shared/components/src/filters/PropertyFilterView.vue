<template>
    <SaveView :title="title" @save="save">
        <h1>
            {{ title }}
        </h1>
        <p v-if="options?.description">
            {{ options.description }}
        </p>

        <p v-if="options?.warning" class="warning-box">
            {{ options.warning }}
        </p>

        <p v-if="parentConfiguration && editingConfiguration" class="warning-box">
            {{ $t('%1Ir') }}
        </p>

        <STTitle :level="2">
            {{ $t('Wanneer vragen we dit?') }}
        </STTitle>
        <p v-if="!parentConfiguration">
            {{ texts.intro }}
        </p>
        <PropertyFilterInput v-model="editingConfiguration" :builder="builder" :default-configuration="parentConfiguration" :texts="texts" />
    </SaveView>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import type { PropertyFilter } from '@stamhoofd/structures';
import { Version } from '@stamhoofd/structures';
import { shallowRef } from 'vue';

import { CenteredMessage } from '../overlays/CenteredMessage';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import PropertyFilterInput from './PropertyFilterInput.vue';
import type { PropertyFilterTexts } from './PropertyFilterTexts';
import { getPropertyFilterTexts } from './PropertyFilterTexts';
import type { UIFilterBuilder } from './UIFilter';

const props = withDefaults(defineProps<{
    title?: string;
    options?: { warning?: string; description?: string };
    builder: UIFilterBuilder;
    parentConfiguration?: PropertyFilter | null;
    configuration: PropertyFilter | null;
    setConfiguration: (configuration: PropertyFilter | null) => void;
    texts?: PropertyFilterTexts;
}>(), {
    title: '',
    options: () => ({}),
    parentConfiguration: null,
    texts: () => getPropertyFilterTexts('questionnaire', 'members'),
});

const dismiss = useDismiss();
const editingConfiguration = shallowRef<PropertyFilter | null>(props.configuration);

async function save() {
    props.setConfiguration(editingConfiguration.value);
    await dismiss({ force: true });
}

function isChanged() {
    if (editingConfiguration.value === null || props.configuration === null) {
        return editingConfiguration.value !== props.configuration;
    }
    return JSON.stringify(editingConfiguration.value.encode({ version: Version })) !== JSON.stringify(props.configuration.encode({ version: Version }));
}

async function shouldNavigateAway() {
    if (!isChanged()) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
}

defineExpose({ shouldNavigateAway });
</script>
