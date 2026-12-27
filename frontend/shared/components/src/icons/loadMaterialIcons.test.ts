import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { searchIcons } from '@stamhoofd/ui/inputs/searchIcons.ts';
import { parseSvgIcon } from '@stamhoofd/ui/typography/parseSvgIcon.ts';
import { Language } from '@stamhoofd/types/Language';
import { afterEach, expect, test } from 'vitest';
import { loadMaterialIcons } from './loadMaterialIcons.ts';

const original = I18nController.shared;
afterEach(() => {
    I18nController.shared = original;
});

test.each([
    [Language.Dutch, 'handbal', 'Handbal'],
    [Language.French, 'handball', 'Handball'],
    [Language.English, 'handball', 'Handball'],
])('finds icons in %s', async (language, query, label) => {
    I18nController.shared = { language } as I18nController;
    expect(searchIcons(await loadMaterialIcons(), query)[0]).toMatchObject({ name: 'sports_handball', label });
});

test('every icon has a unique name and shapes that can be drawn', async () => {
    I18nController.shared = { language: Language.Dutch } as I18nController;
    const icons = await loadMaterialIcons();
    expect(new Set(icons.map(icon => icon.name)).size).toBe(icons.length);
    expect(icons.filter(icon => !icon.label || !icon.keywords || parseSvgIcon(icon.svg) === null)).toEqual([]);
});
