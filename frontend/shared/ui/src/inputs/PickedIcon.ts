/**
 * The icon a user chose in an STIconPicker. Draw it with
 * `<STThumbnail v-bind="getPickedIconProps(picked)" :color="color" />`.
 *
 * Either an icon of the Stamhoofd icon set, the markup of an own svg that gets the chosen color, or an image with its own colors.
 */
export type PickedIcon = { icon: string } | { svg: string } | { src: string };

/** Only the known fields: `v-bind` would also put an `innerHTML` from saved data on the page. */
export function getPickedIconProps(picked: PickedIcon): PickedIcon {
    if ('icon' in picked) {
        return { icon: picked.icon };
    }
    return 'svg' in picked ? { svg: picked.svg } : { src: picked.src };
}

/** An icon users can search for. */
export type IconOption = {
    /** Unique in its list. For the Stamhoofd icon set, the name of the icon. */
    name: string;
    /** Translated name, for screen readers and as tooltip. */
    label: string;
    /** Translated words that also find the icon, separated by commas. */
    keywords: string;
};

/** An icon of another icon set, with the markup of its svg. */
export type SvgIconOption = IconOption & { svg: string };
