<template>
    <STMenu :title="bottomSheet ? label : undefined" :label="label" :spacing="bottomSheet ? 'large' : 'default'" :loading="loadingMore">
        <template #prefix>
            <div class="colors" :data-bottom-sheet="bottomSheet ? '' : undefined">
                <STColorSwatches v-model="color" />
            </div>
            <div @keydown="onSearchKeydown">
                <STMenuSearch ref="searchBar" v-model="query" :placeholder="searchText" standalone />
            </div>
        </template>
        <template #list-prefix>
            <div ref="grid" class="icons" :data-bottom-sheet="bottomSheet ? '' : undefined" role="listbox" :aria-label="label" @keydown="onGridKeydown">
                <div v-for="group of visibleGroups" :key="group.id" class="group" role="group" :aria-label="group.title">
                    <div v-if="group.title" class="title" aria-hidden="true">
                        {{ group.title }}
                    </div>
                    <button
                        v-for="tile of group.tiles"
                        :key="tile.id"
                        type="button"
                        class="tile"
                        role="option"
                        :aria-selected="tile.selected"
                        :aria-label="tile.label"
                        :title="tile.label"
                        :tabindex="tile.id === tabStop ? 0 : -1"
                        @click="tile.choose()"
                        @focus="focusedId = tile.id"
                    >
                        <STThumbnail v-bind="getPickedIconProps(tile.icon)" :color="color" :variant="tile.selected ? undefined : 'transparent'" size="large" />
                    </button>
                </div>
            </div>
            <div ref="footer" class="more" :data-bottom-sheet="bottomSheet ? '' : undefined">
                <div v-if="isEmpty" role="status">
                    <STSecondaryText :label="loadingFailed ? loadingFailedText : noResultsText" />
                </div>
                <STMessageBox v-if="invalidFile" variant="error" size="small">
                    {{ invalidFileText }}
                </STMessageBox>
                <STButton variant="text" size="small" @click="fileInput?.click()">
                    {{ uploadText }}
                </STButton>
                <input ref="fileInput" type="file" hidden :accept="acceptedFiles" data-testid="icon-file-input" @change="onFile">
            </div>
        </template>
    </STMenu>
</template>

<script setup lang="ts">
import { useDismiss } from '@stamhoofd/browser-navigation';
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue';
import STButton from '../actions/STButton.vue';
import STMessageBox from '../feedback/STMessageBox.vue';
import STMenu from '../overlays/STMenu.vue';
import STMenuSearch from '../overlays/STMenuSearch.vue';
import { useBottomSheet } from '../overlays/useBottomSheet.ts';
import { parseSvgIcon } from '../typography/parseSvgIcon.ts';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import { getPickerIcons } from './getPickerIcons.ts';
import type { PickedIcon, SvgIconOption } from './PickedIcon.ts';
import { getPickedIconProps } from './PickedIcon.ts';
import { searchIcons } from './searchIcons.ts';
import STColorSwatches from './STColorSwatches.vue';

/** What an STIconPicker opens below itself, or in a bottom sheet on a phone. */
const props = defineProps<{
    label: string;
    getIcon: () => PickedIcon | null;
    getColor: () => string | null;
    loadMoreIcons?: () => Promise<SvgIconOption[]>;
    chooseHandler: (icon: PickedIcon) => void;
    colorHandler: (color: string | null) => void;
    uploadHandler: (file: File) => void;
}>();

type Tile = { id: string; label: string; icon: PickedIcon; selected: boolean; choose: () => void };

/** More results of the other icon set help nobody: a longer query does. */
const maximumMoreIcons = 72;
const svgType = 'image/svg+xml';
const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];
const acceptedFiles = [svgType, ...imageTypes].join(', ');

const $t = useTranslate();
const searchText = $t('Zoek een icoon');
const uploadText = $t('Eigen icoon uploaden');
const noResultsText = $t('%1XB');
const invalidFileText = $t('We kunnen dit bestand niet als icoon gebruiken. Kies een eenvoudige SVG van maximaal 100 kB, of een PNG, JPEG of WebP.');
// Also for an icon of the other set: only its svg is known
const ownIconText = $t('Ander icoon');
const loadingFailedText = $t('We konden niet alle iconen laden. Controleer je internetverbinding en zoek opnieuw.');
const moreIconsText = $t('Meer iconen');

const dismiss = useDismiss();
const bottomSheet = useBottomSheet();
const searchBar = useTemplateRef('searchBar');
const fileInput = useTemplateRef('fileInput');
const grid = useTemplateRef('grid');
const footer = useTemplateRef('footer');

const color = computed({
    get: () => props.getColor(),
    set: value => props.colorHandler(value),
});

const icons = getPickerIcons($t);
const moreIcons = shallowRef<SvgIconOption[] | null>(null);
const loadingMore = ref(false);
const loadingFailed = ref(false);

const query = ref('');
const invalidFile = ref(false);
const searching = computed(() => query.value.trim() !== '');

watch(query, async () => {
    if (!searching.value || !props.loadMoreIcons || moreIcons.value || loadingMore.value) {
        return;
    }
    loadingMore.value = true;
    loadingFailed.value = false;
    try {
        moreIcons.value = await props.loadMoreIcons();
    } catch (error) {
        // The own icons still work, and the next search tries again
        console.error(error);
        loadingFailed.value = true;
    }
    loadingMore.value = false;
});

/** An uploaded icon or image shows before the other icons. */
const ownIcon = computed(() => {
    const icon = props.getIcon();
    return icon && !('icon' in icon) ? icon : null;
});

const visibleGroups = computed(() => {
    const selected = props.getIcon();
    const tiles: Tile[] = searchIcons(icons, query.value).map(({ name, label }) => ({
        id: name,
        label,
        icon: { icon: name },
        selected: !!selected && 'icon' in selected && selected.icon === name,
        choose: () => choose({ icon: name }),
    }));
    if (ownIcon.value && !searching.value) {
        const icon = ownIcon.value;
        tiles.unshift({ id: 'own-icon', label: ownIconText, icon, selected: true, choose: () => choose(icon) });
    }
    const groups: { id: string; title?: string; tiles: Tile[] }[] = [{ id: 'icons', tiles }];
    if (searching.value && moreIcons.value) {
        groups.push({
            id: 'more',
            title: moreIconsText,
            tiles: searchIcons(moreIcons.value, query.value).slice(0, maximumMoreIcons).map(option => ({
                id: 'more-' + option.name,
                label: option.label,
                icon: { svg: option.svg },
                selected: !!selected && 'svg' in selected && selected.svg === option.svg,
                choose: () => choose({ svg: option.svg }),
            })),
        });
    }
    return groups.filter(group => group.tiles.length > 0);
});

const visibleTiles = computed(() => visibleGroups.value.flatMap(group => group.tiles));
const isEmpty = computed(() => visibleTiles.value.length === 0 && !loadingMore.value);

// Tab stops once at the icons: at the last focused one, the chosen one or the first one
const focusedId = ref<string | null>(null);
const tabStop = computed(() => (visibleTiles.value.find(tile => tile.id === focusedId.value) ?? visibleTiles.value.find(tile => tile.selected) ?? visibleTiles.value[0])?.id);
watch(query, () => {
    focusedId.value = null;
    invalidFile.value = false;
});

async function choose(icon: PickedIcon) {
    props.chooseHandler(icon);
    await dismiss({ force: true });
}

async function onFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // So choosing the same file again also counts
    input.value = '';
    if (!file) {
        return;
    }
    if (imageTypes.includes(file.type)) {
        props.uploadHandler(file);
        await dismiss({ force: true });
        return;
    }
    const svg = file.type === svgType ? await file.text() : null;
    invalidFile.value = svg === null || parseSvgIcon(svg) === null;
    if (svg !== null && !invalidFile.value) {
        await choose({ svg });
        return;
    }
    // The message makes the end of the menu higher
    await nextTick();
    footer.value?.scrollIntoView({ block: 'nearest' });
}

function getButtons() {
    return [...grid.value?.querySelectorAll('button') ?? []];
}

function onSearchKeydown(event: KeyboardEvent) {
    if (event.isComposing || !(event.target instanceof HTMLInputElement)) {
        return;
    }
    if (event.key === 'ArrowDown') {
        event.preventDefault();
        getButtons().find(button => button.tabIndex === 0)?.focus();
    } else if (event.key === 'Enter' && searching.value && visibleTiles.value.length) {
        event.preventDefault();
        visibleTiles.value[0].choose();
    }
}

/** The closest icon in the row above or below, whatever the number of columns and also between two groups. */
function findInNextRow(buttons: HTMLElement[], current: HTMLElement, direction: 1 | -1) {
    const from = current.getBoundingClientRect();
    const others = buttons
        .map(button => ({ button, rect: button.getBoundingClientRect() }))
        .filter(({ rect }) => (rect.top - from.top) * direction > 1);
    const rowTop = direction === 1 ? Math.min(...others.map(({ rect }) => rect.top)) : Math.max(...others.map(({ rect }) => rect.top));
    return others
        .filter(({ rect }) => Math.abs(rect.top - rowTop) <= 1)
        .sort((a, b) => Math.abs(a.rect.left - from.left) - Math.abs(b.rect.left - from.left))[0]?.button;
}

function onGridKeydown(event: KeyboardEvent) {
    const buttons = getButtons();
    const index = buttons.findIndex(button => button === event.target);
    if (index === -1 || event.altKey || event.ctrlKey || event.metaKey) {
        return;
    }
    let next: HTMLElement | undefined;
    switch (event.key) {
        case 'ArrowRight':
            next = buttons[index + 1];
            break;
        case 'ArrowLeft':
            next = buttons[index - 1];
            break;
        case 'ArrowDown':
            next = findInNextRow(buttons, buttons[index], 1);
            break;
        case 'ArrowUp': {
            next = findInNextRow(buttons, buttons[index], -1);
            if (!next) {
                event.preventDefault();
                searchBar.value?.focus();
                return;
            }
            break;
        }
        case 'Home':
            next = buttons[0];
            break;
        case 'End':
            next = buttons[buttons.length - 1];
            break;
        default:
            return;
    }
    event.preventDefault();
    next?.focus();
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.colors {
    padding: 8px 12px;
    border-bottom: $border-width-thin solid $color-border-lighter;

    &[data-bottom-sheet] {
        padding: 6px 16px;
    }
}

// An advanced option, so it stays in the background
.more {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 4px 16px 14px;

    &[data-bottom-sheet] {
        padding: 0 20px 20px;
    }
}

.icons {
    padding: 8px 10px 4px;

    &[data-bottom-sheet] {
        padding: 10px 12px 6px;
    }

    > .group {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(36px, 1fr));
        justify-items: center;

        @media (pointer: coarse) {
            grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
        }

        > .title {
            grid-column: 1 / -1;
            justify-self: start;
            padding: 10px 6px 4px;
            color: $color-gray-1;
            font-size: 12px;
            font-weight: $font-weight-medium;
            line-height: 16px;
        }
    }
}

.tile {
    // The size of the thumbnail
    --block-width: 32px;

    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;

    @media (pointer: coarse) {
        --block-width: 38px;
        width: 44px;
        height: 44px;
    }

    @media (hover: hover) {
        &:hover:not([aria-selected='true']) {
            background: $color-background-shade;
        }
    }

    &:active {
        background: $color-background-shade-darker;
    }

    &:focus-visible {
        @include focus-outline;
        outline-offset: -2px;
    }
}
</style>
