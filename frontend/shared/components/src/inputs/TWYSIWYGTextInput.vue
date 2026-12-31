<template>
    <STInputBox :title="title">
        <div class="style-input-list">
            <div
                v-for="language of listedLanguages"
                :key="language ?? 'def'" class="t-wysiwyg-text-input"
            >
                <WYSIWYGTextInput
                    :label="title ? (language ? `${title} (${language.toUpperCase()})` : title) : undefined"
                    :model-value="getForLanguage(language)"
                    :placeholder="typeof placeholder === 'string' ? placeholder : (language ? placeholder.get(language) : placeholder.toString()) ?? ''"
                    :heading-start-level="headingStartLevel"
                    :color="color"
                    :editor-class="editorClass"
                    @update:model-value="setForLanguage($event, language)"
                />
                <span v-if="language">
                    {{ language.toUpperCase() }}
                </span>
            </div>
        </div>

        <template #right>
            <TInputButton v-model="value" :translating="translating" @translate="translateToOtherLanguages" />
        </template>
    </STInputBox>
</template>

<script setup lang="ts">
import type { TranslatedString } from '@stamhoofd/structures';
import { RichText } from '@stamhoofd/structures';
import { TranslatedRichText, TranslatedRichTextPatch } from '@stamhoofd/structures/TranslatedRichText.js';
import type { Language } from '@stamhoofd/types/Language';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useValidation } from '../errors/useValidation';
import type { Validator } from '../errors/Validator';
import { useListedLanguages } from './hooks/useListedLanguages';
import { useTranslateRichText } from './hooks/useTranslateRichText';
import STInputBox from './STInputBox.vue';
import TInputButton from './TInputButton.vue';
import WYSIWYGTextInput from './WYSIWYGTextInput.vue';

const value = defineModel<TranslatedRichText>({ required: true });

const props = withDefaults(
    defineProps<{
        title: string;
        placeholder?: string | TranslatedString;
        headingStartLevel?: number;
        color?: string | null;
        editorClass?: string;
        /** Blocks saving while a translation is running */
        validator: Validator | null;
    }>(), {
        title: '',
        placeholder: '',
        headingStartLevel: 2,
        color: null,
        editorClass: '',
    },
);

const listedLanguages = useListedLanguages(value);
const { translating, translateToOtherLanguages } = useTranslateRichText(value, { headingStartLevel: props.headingStartLevel });

if (props.validator) {
    useValidation(props.validator, () => {
        if (translating.value) {
            // The view closes after a save, and the translation would be lost
            new Toast($t('Wacht tot de automatische vertaling klaar is voor je opslaat.'), 'info').show();
            return false;
        }
        return true;
    });
}

function getForLanguage(lang: Language | null): RichText {
    if (lang === null) {
        return value.value.toRichText();
    }
    return value.value.getIfExists(lang) ?? RichText.create({});
}

function setForLanguage(val: RichText, lang: Language | null) {
    if (lang === null) {
        // Just set without defining the editor language
        value.value = new TranslatedRichText(val);
        return;
    }

    // A cleared language stays (readers get another language), otherwise its editor disappears while the text is being rewritten
    value.value = value.value.patch(new TranslatedRichTextPatch({ [lang]: val }));
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use '@stamhoofd/scss/base/text-styles.scss';

.t-wysiwyg-text-input {
    position: relative;

    > span {
        position: absolute;
        right: 10px;
        top: 10px;
        pointer-events: none;
        user-select: none;
        white-space: nowrap;
        @extend %style-input;
        color: $color-dark;
        opacity: 0.5;
    }
}
</style>
