<template>
    <STMenu :title="title" :spacing="bottomSheet ? 'large' : 'default'" :submit-label="file ? useText : chooseText" @submit="submit">
        <template #list-prefix>
            <!-- Takes the focus, so Escape goes back to the icons -->
            <div ref="content" class="content" tabindex="-1" :data-bottom-sheet="bottomSheet ? '' : undefined">
                <STMessageBox v-if="invalidFile" variant="error" size="small">
                    {{ invalidFileText }}
                </STMessageBox>

                <template v-if="file">
                    <div class="preview">
                        <figure class="example">
                            <span class="original"><img :src="file.url" alt=""></span>
                            <figcaption><STSecondaryText :label="fileText" /></figcaption>
                        </figure>
                        <span class="arrow"><STIcon name="arrow-right" /></span>
                        <figure class="example">
                            <span class="result">
                                <span class="enlarged">
                                    <STThumbnail v-bind="file.svg === null ? { src: file.url } : { svg: file.svg }" :color="color ?? placeholderColor" size="large" />
                                </span>
                            </span>
                            <figcaption><STSecondaryText :label="resultText" /></figcaption>
                        </figure>
                    </div>
                    <STColorSwatches v-if="file.svg !== null" v-model="color" :placeholder="placeholderColor" />
                    <STSecondaryText :label="file.svg === null ? imageResultText : svgResultText" />
                    <STButton class="other-file" variant="text" size="small" @click="fileInput?.click()">
                        {{ otherFileText }}
                    </STButton>
                </template>

                <template v-else>
                    <div v-for="type of types" :key="type.title" class="type">
                        <STThumbnail v-bind="type.thumbnail" size="large" />
                        <div>
                            <h3 class="title">
                                {{ type.title }}
                            </h3>
                            <STSecondaryText :label="type.description" />
                        </div>
                    </div>
                </template>

                <input ref="fileInput" type="file" hidden :accept="acceptedFiles" data-testid="icon-file-input" @change="onFile">
            </div>
        </template>
    </STMenu>
</template>

<script setup lang="ts">
import { useDismiss } from '@stamhoofd/browser-navigation';
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue';
import STButton from '../actions/STButton.vue';
import STMessageBox from '../feedback/STMessageBox.vue';
import STMenu from '../overlays/STMenu.vue';
import { useBottomSheet } from '../overlays/useBottomSheet.ts';
import { parseSvgIcon } from '../typography/parseSvgIcon.ts';
import STIcon from '../typography/STIcon.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import type { PickedIcon } from './PickedIcon.ts';
import STColorSwatches from './STColorSwatches.vue';

/** Explains which files work as an own icon, and shows what a file becomes before it is used. Opens from an STIconPickerMenu. */
const props = defineProps<{
    getColor: () => string | null;
    placeholderColor: string | null;
    colorHandler: (color: string | null) => void;
    chooseHandler: (icon: PickedIcon) => void;
    uploadHandler: (file: File) => void;
}>();

const svgType = 'image/svg+xml';
const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];
const acceptedFiles = [svgType, ...imageTypes].join(', ');

const $t = useTranslate();
const title = $t('Eigen icoon');
const chooseText = $t('%ZuJ');
const useText = $t('Icoon gebruiken');
const otherFileText = $t('Ander bestand kiezen');
const fileText = $t('Jouw bestand');
const resultText = $t('Jouw icoon');
const svgResultText = $t('Alle vormen krijgen de gekozen kleur. Zie je een egaal vlak, of ontbreekt er iets? Haal de achtergrond uit je SVG en zet tekst om naar vormen, of gebruik een PNG.');
const imageResultText = $t('De gekozen kleur heeft geen invloed op het icoontje.');
const invalidFileText = $t('We kunnen dit bestand niet als icoon gebruiken. Kies een eenvoudige SVG van maximaal 100 kB, of een PNG, JPEG of WebP.');

const dismiss = useDismiss();
const bottomSheet = useBottomSheet();
const content = useTemplateRef('content');
const fileInput = useTemplateRef('fileInput');

onMounted(() => content.value?.focus({ preventScroll: true }));

const color = computed({
    get: () => props.getColor(),
    set: value => props.colorHandler(value),
});

const types = computed(() => [
    {
        title: $t('SVG: krijgt de kleur die je kiest'),
        description: $t('We nemen enkel de vormen over en geven ze één kleur, ook als je bestand meerdere kleuren heeft. Kies een eenvoudig icoon zonder achtergrond.'),
        thumbnail: { icon: 'heart', color: color.value ?? props.placeholderColor },
    },
    {
        title: $t('PNG, JPEG of WebP: houdt eigen kleuren'),
        description: $t('Handig voor een logo met meerdere kleuren. Kies een vierkante afbeelding.'),
        thumbnail: { icon: 'image', variant: 'gray' as const },
    },
]);

/** The chosen file, with its markup when it is an svg. The url only goes to an img, where an svg can't run scripts. */
const file = shallowRef<{ file: File; svg: string | null; url: string } | null>(null);
const invalidFile = ref(false);

function setFile(value: { file: File; svg: string | null } | null) {
    if (file.value) {
        URL.revokeObjectURL(file.value.url);
    }
    file.value = value && { ...value, url: URL.createObjectURL(value.file) };
}

/** Counts the chosen files, so a file that takes long to read never replaces a newer one. */
let latestChoice = 0;
let submitted = false;
onBeforeUnmount(() => {
    latestChoice++;
    setFile(null);
});

/** The markup of an svg, or null for a file that we can't read or draw. */
async function readSvg(chosen: File) {
    try {
        const svg = await chosen.text();
        return parseSvgIcon(svg) === null ? null : svg;
    } catch {
        // For example a file that was moved, or that is only in the cloud
        return null;
    }
}

async function onFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const chosen = input.files?.[0];
    // So choosing the same file again also counts
    input.value = '';
    if (!chosen) {
        return;
    }
    const choice = ++latestChoice;
    const svg = chosen.type === svgType ? await readSvg(chosen) : null;
    if (choice !== latestChoice) {
        return;
    }
    invalidFile.value = svg === null && !imageTypes.includes(chosen.type);
    setFile(invalidFile.value ? null : { file: chosen, svg });
}

async function submit() {
    if (!file.value) {
        fileInput.value?.click();
        return;
    }
    // The view still accepts clicks while it closes
    if (submitted) {
        return;
    }
    submitted = true;
    if (file.value.svg === null) {
        props.uploadHandler(file.value.file);
    } else {
        props.chooseHandler({ svg: file.value.svg });
    }
    await dismiss({ force: true });
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.content {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 16px;
    padding: 16px;
    outline: none;

    &[data-bottom-sheet] {
        padding: 20px;
    }

    > .other-file {
        align-self: flex-start;
    }
}

.type {
    display: flex;
    gap: 12px;

    > :first-child {
        flex: none;
    }

    .title {
        margin-bottom: 2px;
        color: $color-dark;
        font-size: 14px;
        font-weight: $font-weight-semibold;
        line-height: 20px;
    }
}

.preview {
    display: flex;
    justify-content: center;
    gap: 20px;
    padding: 6px 0;

    > .arrow {
        display: flex;
        margin-top: 18px;
        color: $color-gray-1;
    }

    > .example {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        margin: 0;
    }

    // Larger than in the rest of the app, to judge the shapes, but with the same proportions
    .result {
        --block-width: 32px;
        padding: 14px;

        > .enlarged {
            display: flex;
            transform: scale(1.875);
        }
    }

    .original {
        box-sizing: border-box;
        width: 60px;
        height: 60px;
        padding: 8px;
        border-radius: 12px;
        // Most files are made for a white page, also in the dark theme
        background: white;
        box-shadow: inset 0 0 0 1px $color-shadow;

        > img {
            display: block;
            width: 100%;
            height: 100%;
            object-fit: contain;
        }
    }
}
</style>
