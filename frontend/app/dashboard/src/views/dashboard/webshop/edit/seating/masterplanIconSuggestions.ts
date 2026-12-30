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
        { name: 'arrow-right', label: $t('Pijl'), keywords: $t('richting, weg, looproute') },
        { name: 'emergency-exit', label: $t('Nooduitgang'), keywords: $t('vluchtweg, evacuatie, brand, uitgang'), sign: green, showDirection: true },
        { name: 'entrance', label: $t('Ingang'), keywords: $t('inkom, deur, toegang') },
        { name: 'toilet', label: $t('Toilet'), keywords: $t('wc, sanitair') },
        { name: 'wheelchair', label: $t('Rolstoel'), keywords: $t('toegankelijk, helling') },
        { name: 'elevator', label: $t('Lift'), keywords: $t('verdieping, omhoog') },
        { name: 'coat-hanger', label: $t('Vestiaire'), keywords: $t('jassen, garderobe, kapstok') },
        { name: 'beer', label: $t('Bar'), keywords: $t('drank, toog, foyer') },
        { name: 'cutlery', label: $t('Eten'), keywords: $t('restaurant, keuken, catering') },
        { name: 'ticket', label: $t('Kassa'), keywords: $t('tickets, onthaal, controle') },
        { name: 'info-filled', label: $t('Info'), keywords: $t('onthaal, balie, vragen') },
        { name: 'first-aid', label: $t('EHBO'), keywords: $t('eerste hulp, rode kruis'), sign: green },
        { name: 'sliders', label: $t('Regie'), keywords: $t('geluid, licht, techniek') },
        { name: 'camera', label: $t('Camera'), keywords: $t('foto, opname, pers') },
        { name: 'music', label: $t('Muziek'), keywords: $t('orkest, koor, dj') },
    ];
}
