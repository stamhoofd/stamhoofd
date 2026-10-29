<template>
    <STInputBox :title="title">
        <div class="style-input-list">
            <div
                v-for="language of listedLanguages"
                :key="language ?? 'def'" class="textarea-overlay"
            >
                <STTextarea
                    autocomplete="off"
                    data-1p-ignore
                    :label="title ? (language ? `${title} (${language.toUpperCase()})` : title) : undefined"
                    :placeholder="placeholder"
                    :model-value="getForLanguage(language)"
                    @update:model-value="setForLanguage($event, language)"
                />
                <span v-if="language">
                    {{ language.toUpperCase() }}
                </span>
            </div>
        </div>

        <template #right>
            <TInputButton v-model="value" />
        </template>
    </STInputBox>
</template>

<script setup lang="ts">
import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import type { TranslatedString } from '@stamhoofd/structures';
import type { Language } from '@stamhoofd/types/Language';
import STTextarea from '@stamhoofd/ui/inputs/STTextarea.vue';
import { computed } from 'vue';
import { useSwitchLanguage } from '../views/hooks/useSwitchLanguage';
import { registerTranslateableComponent } from './hooks/useEditorContext';
import TInputButton from './TInputButton.vue';

const value = defineModel<TranslatedString>({ required: true });

if (typeof value.value === 'string') {
    throw new Error('TTextarea must be used with a TranslatedString');
}

const { hasLanguages } = useSwitchLanguage();
registerTranslateableComponent(value);

withDefaults(
    defineProps<{
        title: string;
        placeholder?: string;
    }>(), {
        title: '',
        placeholder: '',
    },
);

const listedLanguages = computed(() => {
    if (!hasLanguages || value.value.isDefault) {
        return [null];
    }
    const l = value.value.languages;

    // Sort by languages order
    return I18nController.shared.availableLanguages.filter(ll => l.includes(ll));
});

function getForLanguage(lang: Language | null) {
    if (lang === null) {
        return value.value.toString();
    }
    return value.value.getIfExists(lang) ?? '';
}

function setForLanguage(val: string, lang: Language | null) {
    if (lang === null || !hasLanguages) {
        // Just set as string without defining the editor language
        value.value = value.value.patch(val);
        return;
    }

    if (!val && value.value.languages.length <= 1) {
        // Nothing left to translate, so drop back to an untranslated value like TInputButton does
        value.value = value.value.patch('');
        return;
    }

    value.value = value.value.patch({
        [lang]: val || null,
    });
}
</script>
