import type { IconOption } from '@stamhoofd/ui/inputs/PickedIcon.ts';

export type MasterplanIconOption = IconOption & {
    /** Color of the sign behind the icon, when it usually has one */
    sign?: string;
    /** People have to find it from everywhere */
    showDirection?: boolean;
};

/** The icons that people often need on a plan. They show first in the icon picker. */
export function getMasterplanIconSuggestions(): MasterplanIconOption[] {
    // The color of the real signs in a building
    const green = '#12834b';
    return [
        { name: 'arrow-right', label: $t('%ae1'), keywords: $t('%aaO') },
        { name: 'emergency-exit', label: $t('%aaN'), keywords: $t('%agb'), sign: green, showDirection: true },
        { name: 'entrance', label: $t('%aea'), keywords: $t('%adn') },
        { name: 'toilet', label: $t('%aax'), keywords: $t('%aak') },
        { name: 'wheelchair', label: $t('%aXF'), keywords: $t('%ai8') },
        { name: 'elevator', label: $t('%aaZ'), keywords: $t('%acv') },
        { name: 'coat-hanger', label: $t('%aaI'), keywords: $t('%aee') },
        { name: 'beer', label: $t('%acj'), keywords: $t('%adQ') },
        { name: 'cutlery', label: $t('%abs'), keywords: $t('%adR') },
        { name: 'ticket', label: $t('%afK'), keywords: $t('%aaM') },
        { name: 'info-filled', label: $t('%aUo'), keywords: $t('%abn') },
        { name: 'first-aid', label: $t('%aYm'), keywords: $t('%ahK'), sign: green },
        { name: 'sliders', label: $t('%aaL'), keywords: $t('%adg') },
        { name: 'camera', label: $t('%aY6'), keywords: $t('%acr') },
        { name: 'music', label: $t('%aUx'), keywords: $t('%acU') },
    ];
}
