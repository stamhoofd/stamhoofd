/** Every icon is a file of its own, so only the chosen one is downloaded */
const icons = import.meta.glob<string>('../../../assets/images/icons/*.svg', { query: '?raw', import: 'default' });

/** The svg of an icon of the Stamhoofd icon set, for places that can not use the icon font. Null for an unknown name. */
export async function loadIconMarkup(name: string): Promise<string | null> {
    return await icons[`../../../assets/images/icons/${name}.svg`]?.() ?? null;
}
