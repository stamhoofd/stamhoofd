<template>
    <STMenu :title="bottomSheet ? dropdown.label : undefined" :label="dropdown.label" :spacing="bottomSheet ? 'large' : 'default'" @submit="close">
        <template v-if="dropdown.searchable" #prefix>
            <STMenuSearch v-model="query" />
        </template>
        <template v-for="(option, index) of visibleOptions" :key="option.value">
            <hr v-if="bottomSheet && index > 0" class="divider" :data-left="hasThumbnails ? 'image' : (option.icon ? 'icon' : undefined)" aria-hidden="true">
            <STMenuItem class="option" :data-bottom-sheet="bottomSheet ? '' : undefined" :label="option.label" :description="option.description" check="checkmark" :checked="option.value === getSelected()" @click="choose(option)">
                <template v-if="option.icon || hasThumbnails" #left>
                    <STThumbnail v-if="option.image" :src="option.image" :icon="option.icon" />
                    <STThumbnail v-else-if="option.color && (option.icon || option.svg)" filled :icon="option.icon" :svg="option.svg" :color="option.color" />
                    <span v-else class="option-icon" :data-image-width="hasThumbnails ? '' : undefined">
                        <img v-if="option.flag" class="flag" :src="option.flag" alt="">
                        <STIcon v-else-if="option.icon" :name="option.icon" :variant="option.iconVariant" size="small" />
                    </span>
                </template>
            </STMenuItem>
        </template>
    </STMenu>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import { computed, ref } from 'vue';
import STMenu from '../overlays/STMenu.vue';
import STMenuItem from '../overlays/STMenuItem.vue';
import STMenuSearch from '../overlays/STMenuSearch.vue';
import { useBottomSheet } from '../overlays/useBottomSheet.ts';
import STIcon from '../typography/STIcon.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import type { DropdownOption } from './DropdownOption.ts';

/** The `options` of an STDropdown, which presents this menu below itself, or in a bottom sheet on a phone. */
const props = defineProps<{
    /** The props of the dropdown. */
    dropdown: {
        label?: string;
        searchable?: boolean;
        options?: DropdownOption[];
    };
    /** The value of the chosen option. */
    getSelected: () => any;
    chooseHandler: (option: DropdownOption) => void;
}>();

const dismiss = useDismiss();
const bottomSheet = useBottomSheet();
const hasThumbnails = computed(() => props.dropdown.options?.some(option => option.image || option.flag || option.color) ?? false);

const query = ref('');
const visibleOptions = computed(() => {
    const search = normalize(query.value.trim());
    return props.dropdown.options?.filter(option => normalize(option.label).includes(search)) ?? [];
});

/** Without accents and capitals, so “belgie” finds “België”. */
function normalize(text: string) {
    return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase();
}

async function choose(option: DropdownOption) {
    props.chooseHandler(option);
    await close();
}

async function close() {
    await dismiss({ force: true });
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

// As roomy in the bottom sheet as on a touch screen, also in a narrow window with a mouse
.option[data-bottom-sheet] {
    min-height: 44px;
    padding-top: 9px;
    padding-bottom: 9px;
}

.option-icon {
    display: flex;
    flex: none;
    justify-content: center;

    // The width of a medium STThumbnail, so the labels line up with those of the options with an image
    &[data-image-width] {
        width: 20px;
    }
}

// 15 px wide without its transparent margin
.flag {
    flex: none;
    width: 18px;
    height: 18px;
}

.divider {
    height: $border-width-thin;
    margin: 0 8px;
    border: 0;
    background: $color-border-lighter;

    // Starts at the label of an STMenuItem, after its padding, the small icon or the image, and the gap on touch screens
    &[data-left='icon'] {
        margin-left: 36px;
    }

    &[data-left='image'] {
        margin-left: 40px;
    }
}
</style>
