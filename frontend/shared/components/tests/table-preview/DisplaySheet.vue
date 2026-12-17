<template>
    <div class="st-view">
        <STNavigationBar :title="$t('Weergave')" />
        <main data-testid="display-sheet">
            <h1>{{ $t('Weergave') }}</h1>
            <SegmentedControl v-if="!mobile && !automatic" v-model="settings.layout" :items="['columns', 'list']" :labels="[$t('Kolommen'), $t('Lijst')]" />
            <div class="split-inputs">
                <STInputBox :title="$t('Groeperen op')">
                    <Dropdown v-model="settings.group" :disabled="layout === 'columns'">
                        <option value="">
                            {{ $t('Geen') }}
                        </option>
                        <option value="status">
                            {{ $t('Status') }}
                        </option>
                        <option value="place">
                            {{ $t('Methode') }}
                        </option>
                    </Dropdown>
                </STInputBox>
                <STInputBox :title="$t('Volgorde groepen')">
                    <Dropdown v-model="settings.reverse" :disabled="!settings.group || layout === 'columns'">
                        <option :value="false">
                            {{ settings.group === 'place' ? $t('A tot Z') : $t('Nieuw eerst') }}
                        </option>
                        <option :value="true">
                            {{ settings.group === 'place' ? $t('Z tot A') : $t('Geannuleerd eerst') }}
                        </option>
                    </Dropdown>
                </STInputBox>
            </div>
            <div class="split-inputs">
                <STInputBox :title="$t('Sorteren op')">
                    <Dropdown v-model="settings.sort">
                        <option value="name">
                            {{ $t('Naam') }}
                        </option>
                        <option v-if="!automatic" value="id">
                            {{ $t('Bestelnummer') }}
                        </option>
                        <option v-if="!automatic" value="amount">
                            {{ $t('Totaal') }}
                        </option>
                    </Dropdown>
                </STInputBox>
                <STInputBox :title="$t('Volgorde rijen')">
                    <Dropdown v-model="settings.ascending">
                        <option :value="false">
                            {{ settings.sort === 'name' ? $t('Z tot A') : settings.sort === 'id' ? $t('Nieuwste eerst') : $t('Hoogste eerst') }}
                        </option>
                        <option :value="true">
                            {{ settings.sort === 'name' ? $t('A tot Z') : settings.sort === 'id' ? $t('Oudste eerst') : $t('Laagste eerst') }}
                        </option>
                    </Dropdown>
                </STInputBox>
            </div>
            <h2>{{ $t('Zichtbare gegevens') }}</h2>
            <STList>
                <STListItem v-for="field of automatic ? automaticFields : fields" :key="field.key" element-name="label" :selectable="true">
                    <template #left>
                        <Checkbox v-model="settings[layout][field.key]" />
                    </template>
                    {{ field.title }}
                </STListItem>
            </STList>
        </main>
    </div>
</template>

<script lang="ts" setup>
import Checkbox from '#inputs/Checkbox.vue';
import Dropdown from '#inputs/Dropdown.vue';
import SegmentedControl from '#inputs/SegmentedControl.vue';
import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import { automaticFields, fields } from './orders';
import type { Settings } from './orders';

import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { computed } from 'vue';

const props = defineProps<{ settings: Settings; automatic: boolean }>();
const width = useDeviceWidth();
const mobile = computed(() => width.value < 600);
const layout = computed(() => mobile.value ? 'list' : props.automatic ? 'columns' : props.settings.layout);
</script>
