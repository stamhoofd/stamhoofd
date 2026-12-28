<template>
    <div class="st-color-swatches">
        <div class="swatches">
            <div class="presets" role="radiogroup" :aria-label="label">
                <label v-for="option of colors" :key="option.color" class="swatch" :data-placeholder="option.color === placeholderColor ? '' : undefined" :style="{ '--swatch-color': option.color }" :title="option.label">
                    <input v-model="selected" type="radio" class="control" :name="name" :value="option.color" :aria-label="option.label">
                    <span class="circle" />
                </label>
            </div>
            <button type="button" class="swatch" data-custom :data-selected="isCustom ? '' : undefined" :style="isCustom ? { '--swatch-color': shown! } : undefined" :title="customLabel" :aria-label="isCustom && selected ? `${customLabel}: ${selected}` : customLabel" :aria-expanded="showsPicker" @click="showsPicker = !showsPicker">
                <span class="circle" />
            </button>
        </div>
        <STColorPicker v-if="showsPicker" v-model="model" :placeholder="placeholder" />
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, ref, useId } from 'vue';
import { parseHexColor } from './hexColor.ts';
import STColorPicker from './STColorPicker.vue';

const props = withDefaults(defineProps<{
    /** Accessible name. Defaults to “Kleur”. */
    label?: string;
    /** Hex color (#rrggbb) that applies while nothing is chosen, such as an inherited color. Gets a lighter ring. */
    placeholder?: string | null;
}>(), {
    label: undefined,
    placeholder: null,
});

/** Hex color (#rrggbb), of a circle or chosen freely. */
const model = defineModel<string | null>({ default: null });

const $t = useTranslate();
const label = computed(() => props.label ?? $t('Kleur'));
const customLabel = $t('Andere kleur');
const name = useId();

const colors = [
    { color: '#6b6b6b', label: $t('Grijs') },
    { color: '#e5383b', label: $t('Rood') },
    { color: '#f3722c', label: $t('Oranje') },
    { color: '#eab308', label: $t('Geel') },
    { color: '#2fa84f', label: $t('Groen') },
    { color: '#17a2b8', label: $t('Turquoise') },
    { color: '#0053ff', label: $t('Blauw') },
    { color: '#7c4dff', label: $t('Paars') },
    { color: '#e64398', label: $t('Roze') },
];

/** Also selects a circle for a color saved in capitals. Null for text that is no color, which could be other CSS. */
const selected = computed({
    get: () => parseHexColor(model.value ?? ''),
    set: (color) => {
        model.value = color;
    },
});
const placeholderColor = computed(() => selected.value === null ? parseHexColor(props.placeholder ?? '') : null);
const shown = computed(() => selected.value ?? placeholderColor.value);
const isCustom = computed(() => shown.value !== null && !colors.some(option => option.color === shown.value));

/** The gradient circle opens the picker for any other color below the circles. */
const showsPicker = ref(false);
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-color-swatches {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.swatches {
    display: flex;
}

// Nine circles and the gradient, all with the same space in between
.presets {
    display: flex;
    flex: 9 1 0;
}

.swatches > .swatch,
.presets > .swatch {
    flex: 1 1 0;
}

.swatch {
    position: relative;
    isolation: isolate;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 30px;
    padding: 0;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;

    @media (pointer: coarse) {
        height: 40px;
    }

    // Lies invisibly over the circle, so it receives the clicks and the keyboard
    > .control {
        position: absolute;
        z-index: 1;
        inset: 0;
        width: 100%;
        height: 100%;
        margin: 0;
        padding: 0;
        opacity: 0;
        cursor: pointer;
    }

    > .circle {
        display: block;
        box-sizing: border-box;
        width: 22px;
        height: 22px;
        border-radius: 50%;
        background: var(--swatch-color);
        transition: transform 0.15s;

        @media (pointer: coarse) {
            width: 26px;
            height: 26px;
        }
    }

    // Thin, so it needs the contrast correction of a color on the background
    @include color-on-background(var(--swatch-color, transparent), --swatch-ring);

    // A ring in its own color, with a gap in the background color
    > .control:checked + .circle,
    &[data-selected] > .circle {
        box-shadow:
            0 0 0 2px var(--color-current-background, #{$color-background}),
            0 0 0 4px var(--swatch-ring);
    }

    &[data-placeholder] > .circle {
        box-shadow:
            0 0 0 2px var(--color-current-background, #{$color-background}),
            0 0 0 4px color-mix(in srgb, var(--swatch-ring) 40%, transparent);
    }

    &[data-custom] > .circle {
        background: conic-gradient(#ff4d4d, #ffb84d, #f5f04d, #4dd964, #4dc8ff, #5a6bff, #d04dff, #ff4da6, #ff4d4d);
    }

    // The chosen color inside the gradient
    &[data-selected] > .circle {
        background:
            radial-gradient(circle closest-side, var(--swatch-color) 55%, var(--color-current-background, #{$color-background}) 58% 68%, transparent 71%),
            conic-gradient(#ff4d4d, #ffb84d, #f5f04d, #4dd964, #4dc8ff, #5a6bff, #d04dff, #ff4da6, #ff4d4d);
        box-shadow: none;
    }

    > .control:focus-visible + .circle,
    &:focus-visible > .circle {
        @include focus-outline;
        outline-offset: 2px;
        box-shadow: none;
    }

    @media (hover: hover) {
        &:hover > .circle {
            transform: scale(1.1);
        }
    }

    &:active > .circle {
        transform: scale(0.94);
    }
}
</style>
