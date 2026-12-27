import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import type { SvgIconOption } from '@stamhoofd/ui/inputs/PickedIcon.ts';

/** The icons in materialIcons.json: the path of the svg, and per language the name followed by words that also find it. */
type MaterialIcon = { name: string; path: string; words: Record<'nl' | 'fr' | 'en', string> };

/**
 * A selection of Material Symbols (see materialIcons.LICENSE.txt), for `loadMoreIcons` of STIconPicker. Only downloaded
 * once a user searches.
 */
export async function loadMaterialIcons(): Promise<SvgIconOption[]> {
    const icons = (await import('./materialIcons.json')).default as MaterialIcon[];
    const language = I18nController.shared.language;
    return icons.map(({ name, path, words }) => {
        const [label, ...keywords] = words[language].split(', ');
        return {
            name,
            label,
            keywords: keywords.join(', '),
            svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960"><path d="${path}"/></svg>`,
        };
    });
}
