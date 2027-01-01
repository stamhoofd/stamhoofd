<template>
    <STInputBox :title="title">
        <div class="style-input-list">
            <SuffixInput
                v-for="(language, index) of listedLanguages"
                :key="language ?? ''"
                type="text"
                autocomplete="off"
                data-1p-ignore
                :enterkeyhint="enterkeyhint"
                autocapitalize="sentences"
                autocorrect="on"
                :spellcheck="true"
                :placeholder="typeof placeholder === 'string' ? placeholder : (language ? placeholder.get(language) : placeholder.toString()) ?? ''"
                :model-value="getForLanguage(language)"
                :suffix="language ? language.toUpperCase() : ''"
                :autofocus="autofocus && index === 0 ? true: undefined"
                @update:model-value="setForLanguage($event, language)"
                @blur="dropEmptyLanguage(language)"
                @change="dropEmptyLanguage(language)"
            />
        </div>
        <slot />

        <template #right>
            <TInputButton v-model="value" />
        </template>
    </STInputBox>
</template>

<script setup lang="ts">
import type { TranslatedString } from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { useListedLanguages } from './hooks/useListedLanguages';
import SuffixInput from './SuffixInput.vue';
import TInputButton from './TInputButton.vue';
const value = defineModel<TranslatedString>({ required: true });

if (typeof value.value === 'string') {
    throw new Error('TInput must be used with a TranslatedString');
}

const editedLanguages = new Set<Language>();

withDefaults(
    defineProps<{
        title: string;
        placeholder?: string | TranslatedString;
        autofocus?: boolean;
        enterkeyhint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send';
    }>(), {
        title: '',
        placeholder: '',
        autofocus: false,
        enterkeyhint: undefined,
    },
);

const listedLanguages = useListedLanguages(value);

function getForLanguage(lang: Language | null) {
    if (lang === null) {
        return value.value.toString();
    }
    return value.value.getIfExists(lang) ?? '';
}

function setForLanguage(val: string, lang: Language | null) {
    if (lang === null) {
        // Just set as string without defining the editor language
        value.value = value.value.patch(val);
        return;
    }

    // An emptied language is only dropped once the field is left, so it stays while retyping
    editedLanguages.add(lang);
    value.value = value.value.patch({
        [lang]: val,
    });
}

function dropEmptyLanguage(lang: Language | null) {
    if (lang === null) {
        return;
    }

    // Only a language the user emptied themselves is dropped, not one TInputButton just added
    const wasEdited = editedLanguages.delete(lang);
    if (!wasEdited || value.value.getIfExists(lang)) {
        return;
    }

    const patched = value.value.patch({
        [lang]: null,
    });

    // Nothing left to translate, so drop back to an untranslated value like TInputButton does
    value.value = patched.languages.length === 0 ? value.value.patch('') : patched;
}
</script>
