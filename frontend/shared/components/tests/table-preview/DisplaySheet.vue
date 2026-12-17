<template>
    <div class="st-view">
        <STNavigationBar :title="$t('Weergave')" :disable-dismiss="mobile">
            <template v-if="mobile" #right>
                <button class="button navigation highlight" type="button" data-testid="close-button" @click="dismiss()">
                    {{ $t('Sluiten') }}
                </button>
            </template>
        </STNavigationBar>
        <main data-testid="display-sheet" :class="{dinner: spaghetti}">
            <h1>{{ $t('Weergave') }}</h1>
            <SegmentedControl v-if="!mobile && !automatic" v-model="settings.layout" :items="['columns', 'list']" :labels="[$t('Kolommen'), $t('Lijst')]" />
            <div class="split-inputs">
                <STInputBox :title="$t('Groeperen op')">
                    <Dropdown v-model="group" :disabled="layout === 'columns'">
                        <option value="">
                            {{ $t('Niet groeperen') }}
                        </option>
                        <option v-if="!members" value="status">
                            {{ $t('Status') }}
                        </option>
                        <option value="place">
                            {{ members ? $t('Afdeling') : $t('Methode') }}
                        </option>
                        <option v-if="spaghetti" value="time">
                            {{ $t('Tijdstip') }}
                        </option>
                        <option v-if="spaghetti" value="payment">
                            {{ $t('Betaalmethode') }}
                        </option>
                    </Dropdown>
                </STInputBox>
                <STInputBox :title="$t('Volgorde groepen')">
                    <Dropdown v-model="settings.reverse" :disabled="!group || layout === 'columns'">
                        <option :value="false">
                            {{ !group ? '–' : group !== 'status' ? $t('A tot Z') : $t('Nieuw eerst') }}
                        </option>
                        <option :value="true">
                            {{ !group ? '–' : group !== 'status' ? $t('Z tot A') : $t('Geannuleerd eerst') }}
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
                        <option v-if="!automatic || members" value="id">
                            {{ members ? $t('Lidnummer') : spaghetti && layout === 'list' ? $t('Besteldatum') : $t('Bestelnummer') }}
                        </option>
                        <option v-if="!automatic" value="amount">
                            {{ $t('Totaal') }}
                        </option>
                    </Dropdown>
                </STInputBox>
                <STInputBox :title="$t('Volgorde rijen')">
                    <Dropdown v-model="settings.ascending">
                        <option :value="false">
                            {{ settings.sort === 'name' ? $t('Z tot A') : settings.sort === 'id' && !members ? $t('Nieuwste eerst') : $t('Hoogste eerst') }}
                        </option>
                        <option :value="true">
                            {{ settings.sort === 'name' ? $t('A tot Z') : settings.sort === 'id' && !members ? $t('Oudste eerst') : $t('Laagste eerst') }}
                        </option>
                    </Dropdown>
                </STInputBox>
            </div>
            <h2>{{ $t('Zichtbare gegevens') }}</h2>
            <STList>
                <STListItem v-for="field of members ? memberFields : automatic ? automaticFields : spaghetti && layout === 'list' ? listFields : fields" :key="field.key" element-name="label" :selectable="true">
                    <template #left>
                        <Checkbox v-model="visibility[field.key]" />
                    </template>
                    {{ field.title }}
                </STListItem>
            </STList>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import Checkbox from '#inputs/Checkbox.vue';
import Dropdown from '#inputs/Dropdown.vue';
import SegmentedControl from '#inputs/SegmentedControl.vue';
import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import { automaticFields, fields, listFields, memberFields } from './orders';
import type { Settings } from './orders';

import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { computed, onBeforeUnmount, ref } from 'vue';

const props = defineProps<{ settings: Settings; automatic: boolean; spaghetti: boolean; members: boolean }>();
const dismiss = useDismiss();
const group = ref(props.settings.group);
onBeforeUnmount(() => {
    props.settings.group = group.value;
});
const width = useDeviceWidth();
const mobile = computed(() => width.value < 600);
const layout = computed(() => mobile.value ? 'list' : props.automatic ? 'columns' : props.settings.layout);
const visibility = computed(() => props.settings[layout.value] as Settings['list']);
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.dinner {
    --st-list-padding: 8px;
    --st-horizontal-padding: 20px;

    :deep(.st-list-item > .main) {
        min-height: 38px;
    }

    :deep(.st-input-box) {
        min-width: 0;
        margin-block: 0;
        padding-block: 0;
    }

    :deep(.input) {
        height: 38px;
    }

    .split-inputs {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
        margin-top: 12px;
    }

    h2 {
        border-top: 1px solid $color-border;
        padding-top: 18px;
        margin-top: 18px;
    }
}
</style>
