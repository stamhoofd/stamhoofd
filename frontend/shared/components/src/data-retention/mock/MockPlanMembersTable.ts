import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import type { PlatformMember } from '@stamhoofd/structures';

import { Column } from '#tables/classes/Column.ts';
import MembersTableView from '../../members/MembersTableView.vue';

const fieldsByName: Record<string, string> = {
    'Emma Peeters': 'Rijksregisternummer',
    'Lars Janssens': 'Rijksregisternummer, ook van de ouders',
    'Noor Maes': 'Rijksregisternummer',
    'Wout De Smet': 'Rijksregisternummer, ook van de ouders',
    'Lotte Claes': 'Rijksregisternummer',
    'Arne Willems': 'Rijksregisternummer',
    'Fien Goossens': 'Rijksregisternummer, ook van de ouders',
    'Jules Wouters': 'Rijksregisternummer',
};

export function getMockPlanMembersTable(title: string) {
    return new ComponentWithProperties(MembersTableView, {
        customTitle: title,
        customDescription: 'Gepland vanaf 1 februari.',
        customFilter: {},
        hiddenColumnIds: ['age', 'lastRegisteredAt', 'createdAt'],
        extraColumns: [
            new Column<PlatformMember, string>({
                id: 'dataRetentionFields',
                name: 'Wordt gewist',
                getValue: member => fieldsByName[member.member.details.name] ?? '',
                minimumWidth: 200,
                recommendedWidth: 300,
                grow: true,
                allowSorting: false,
            }),
        ],
    });
}
