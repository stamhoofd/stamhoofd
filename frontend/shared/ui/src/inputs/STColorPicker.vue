<template>
    <div class="st-color-picker" :style="{ '--picker-hue': color.hue, '--picker-color': hsvToHex(color) }">
        <div
            ref="area"
            class="area"
            role="slider"
            tabindex="0"
            :aria-label="areaLabel"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="percentage(color.brightness)"
            :aria-valuetext="`${saturationLabel} ${percentage(color.saturation)}%, ${brightnessLabel} ${percentage(color.brightness)}%`"
            data-testid="color-area"
            v-on="areaListeners"
            @keydown="onAreaKeydown"
        >
            <!-- Only once a color is chosen: a thumb on the start color looks like a choice -->
            <span v-if="chosen" class="thumb" :style="{ left: color.saturation * 100 + '%', top: (1 - color.brightness) * 100 + '%' }" />
        </div>
        <!-- No native range: on a touch screen it stops following a finger that also moves up or down -->
        <div
            class="hue"
            role="slider"
            tabindex="0"
            :aria-label="hueLabel"
            aria-valuemin="0"
            :aria-valuemax="maximumHue"
            :aria-valuenow="Math.min(maximumHue, Math.round(color.hue))"
            data-testid="hue-slider"
            v-on="hueListeners"
            @keydown="onHueKeydown"
        >
            <span class="track">
                <span v-if="chosen" class="thumb" :style="{ left: Math.min(1, color.hue / maximumHue) * 100 + '%' }" />
            </span>
        </div>
        <div class="hex">
            <span class="preview" :data-empty="chosen ? undefined : ''" />
            <div class="field" @input.capture="removeHashFromField">
                <!-- Uppercase is only how it looks while typing: changing the text itself would move the cursor -->
                <STInput ref="hexInput" v-model="text" prefix="#" style="text-transform: uppercase" :label="hexLabel" :placeholder="(chosen ?? startColor).slice(1).toUpperCase()" autocomplete="off" autocapitalize="off" :spellcheck="false" @update:model-value="onText" @keydown.enter="resetText" @blur="resetText">
                    <template v-if="clearable || EyeDropper" #actions>
                        <span v-if="clearable" :title="clearLabel">
                            <STButton variant="icon" size="small" icon="close" :label="clearLabel" @click="clear" />
                        </span>
                        <span v-if="EyeDropper" :title="eyeDropperLabel">
                            <STButton variant="icon" size="small" icon="eyedropper" :label="eyeDropperLabel" @click="pickFromScreen" />
                        </span>
                    </template>
                </STInput>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue';
import STButton from '../actions/STButton.vue';
import { useCoarsePointer } from '../hooks/useCoarsePointer.ts';
import { useDragPosition } from '../hooks/useDragPosition.ts';
import type { HsvColor } from './hexColor.ts';
import { hexToHsv, hsvToHex, parseHexColor, removeHashFromField } from './hexColor.ts';
import STInput from './STInput.vue';

const props = withDefaults(defineProps<{
    /** Hex color (#rrggbb) that applies while nothing is chosen. The picker starts there. */
    placeholder?: string | null;
    /** Adds a button to the hex field that clears the color. */
    optional?: boolean;
}>(), {
    placeholder: null,
    optional: false,
});

/** Hex color (#rrggbb). Follows every movement. Null while nothing is chosen. */
const model = defineModel<string | null>({ default: null });

const $t = useTranslate();
const areaLabel = $t('Verzadiging en helderheid');
const saturationLabel = $t('Verzadiging');
const brightnessLabel = $t('Helderheid');
const hueLabel = $t('Tint');
const hexLabel = $t('Hexcode');
const clearLabel = $t('%x');
const eyeDropperLabel = $t('Kleur van het scherm kiezen');

const area = useTemplateRef('area');
const hexInput = useTemplateRef('hexInput');
const coarsePointer = useCoarsePointer();
// 360 is red again, so the slider ends just before it
const maximumHue = 359;
/** Where the picker starts when nothing is chosen yet. */
const startColor = parseHexColor(props.placeholder ?? '') ?? '#0053ff';
// Kept apart from the model: black, white and gray have no hue in hex, so the slider would jump back to red
const color = ref<HsvColor>(hexToHsv(parseHexColor(model.value ?? '') ?? startColor));
/** Null for a saved value that is no color. */
const chosen = computed(() => parseHexColor(model.value ?? ''));
/** Without the #, which stands fixed before the field. */
const text = ref('');

function resetText() {
    text.value = chosen.value?.slice(1).toUpperCase() ?? '';
}

watch(model, (value) => {
    const hex = parseHexColor(value ?? '');
    if (hex && hex !== hsvToHex(color.value)) {
        color.value = hexToHsv(hex);
    }
    // Not while typing: “abc” would become “AABBCC” before the user could type on
    if (parseHexColor(text.value) !== hex) {
        resetText();
    }
}, { immediate: true });

const clearable = computed(() => props.optional && model.value !== null);

function clear() {
    model.value = null;
    color.value = hexToHsv(startColor);
    // The button disappears, so the focus moves. On touch screens not to the field, which would open the keyboard.
    (coarsePointer.value ? area.value : hexInput.value)?.focus({ preventScroll: true });
}

function percentage(value: number) {
    return Math.round(value * 100);
}

function choose(changes: Partial<HsvColor>) {
    color.value = { ...color.value, ...changes };
    model.value = hsvToHex(color.value);
}

function clamp(value: number, maximum = 1) {
    return Math.min(maximum, Math.max(0, value));
}

const areaListeners = useDragPosition(({ x, y }) => choose({ saturation: x, brightness: 1 - y }));
const hueListeners = useDragPosition(({ x }) => choose({ hue: x * maximumHue }));

function onAreaKeydown(event: KeyboardEvent) {
    const step = event.shiftKey ? 0.1 : 0.01;
    const { saturation, brightness } = color.value;
    switch (event.key) {
        case 'ArrowRight':
            choose({ saturation: clamp(saturation + step) });
            break;
        case 'ArrowLeft':
            choose({ saturation: clamp(saturation - step) });
            break;
        case 'ArrowUp':
            choose({ brightness: clamp(brightness + step) });
            break;
        case 'ArrowDown':
            choose({ brightness: clamp(brightness - step) });
            break;
        default:
            return;
    }
    event.preventDefault();
}

function onHueKeydown(event: KeyboardEvent) {
    const step = event.shiftKey ? 10 : 1;
    switch (event.key) {
        case 'ArrowRight':
        case 'ArrowUp':
            choose({ hue: clamp(color.value.hue + step, maximumHue) });
            break;
        case 'ArrowLeft':
        case 'ArrowDown':
            choose({ hue: clamp(color.value.hue - step, maximumHue) });
            break;
        case 'Home':
            choose({ hue: 0 });
            break;
        case 'End':
            choose({ hue: maximumHue });
            break;
        default:
            return;
    }
    event.preventDefault();
}

/** Chooses a color anywhere on the screen. Only in Chrome, Edge and Opera on a computer, and not in the types of TypeScript yet. */
const { EyeDropper } = window as { EyeDropper?: new () => { open(options: { signal: AbortSignal }): Promise<{ sRGBHex: string }> } };
const eyeDropperAbort = new AbortController();
onBeforeUnmount(() => eyeDropperAbort.abort());

async function pickFromScreen() {
    if (!EyeDropper) {
        return;
    }
    try {
        const { sRGBHex } = await new EyeDropper().open({ signal: eyeDropperAbort.signal });
        model.value = parseHexColor(sRGBHex) ?? model.value;
    } catch (error) {
        // The user pressed Escape
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
            throw error;
        }
    }
}

defineExpose({
    focus: () => area.value?.focus({ preventScroll: true }),
});

function onText() {
    const hex = parseHexColor(text.value);
    if (hex) {
        model.value = hex;
    }
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

@mixin thumb {
    box-sizing: border-box;
    width: 18px;
    height: 18px;
    border: 3px solid white;
    border-radius: 50%;
    box-shadow:
        0 0 0 0.5px rgba(black, 0.2),
        0 1px 4px rgba(black, 0.3);

    @media (pointer: coarse) {
        width: 26px;
        height: 26px;
    }
}

.st-color-picker {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.area {
    position: relative;
    height: 140px;
    border-radius: $border-radius;
    background:
        linear-gradient(to top, black, transparent),
        linear-gradient(to right, white, transparent),
        hsl(var(--picker-hue) 100% 50%);
    cursor: crosshair;
    touch-action: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;

    @media (pointer: coarse) {
        height: 180px;
    }

    > .thumb {
        @include thumb;
        position: absolute;
        transform: translate(-50%, -50%);
        background: var(--picker-color);
        pointer-events: none;
    }

    &:focus-visible {
        @include focus-outline;
        outline-offset: 2px;
    }
}

// The whole height of the slider reacts to a finger, not only the thin track
.hue {
    padding: 4px 0;
    border-radius: 6px;
    cursor: pointer;
    touch-action: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;

    @media (pointer: coarse) {
        margin: -8px 0;
        padding: 16px 0;
    }

    > .track {
        position: relative;
        display: block;
        height: 12px;
        border-radius: 6px;
        background: linear-gradient(to right, #f00, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00);

        > .thumb {
            @include thumb;
            position: absolute;
            top: 50%;
            transform: translate(-50%, -50%);
            background: hsl(var(--picker-hue) 100% 50%);
            pointer-events: none;
        }
    }

    &:focus-visible {
        @include focus-outline;
        outline-offset: 2px;
    }
}

.hex {
    display: flex;
    align-items: center;
    gap: 10px;

    > .preview {
        flex: none;
        width: 32px;
        height: 32px;
        border-radius: 50%;
        background: var(--picker-color);
        box-shadow: inset 0 0 0 1px $color-shadow;

        &[data-empty] {
            background: none;
        }
    }

    > .field {
        flex: 1 1 auto;
        min-width: 0;
    }
}
</style>
