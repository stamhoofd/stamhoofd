import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { Permissions, Platform, UserPermissions, UserWithMembers, WebshopStatus } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent } from 'vue';
import type { GroupUIFilterBuilder } from '../GroupUIFilter';
import type { MultipleChoiceFilterBuilder } from '../MultipleChoiceUIFilter';
import { openWebshopsFilter, useGetWebshopUIFilterBuilders } from './webshops';

function getRootBuilder() {
    const context = new SessionContext(null, Platform.create({}));
    context.user = UserWithMembers.create({
        email: 'admin@example.com',
        permissions: UserPermissions.create({ globalPermissions: Permissions.create({ level: PermissionLevel.Full }) }),
    });
    let root: GroupUIFilterBuilder | undefined;
    render(defineComponent({
        setup() {
            root = useGetWebshopUIFilterBuilders().getWebshopUIFilterBuilders()[0] as GroupUIFilterBuilder;
            return () => null;
        },
    }), {
        global: { provide: { $context: context, stamhoofd_app: 'admin' } },
    });
    return root!;
}

const nameFilter: StamhoofdFilter = { name: { $contains: 'concert' } };

test.each([
    { name: 'the default filter', filter: openWebshopsFilter, descriptions: ['Nu open is Ja'] },
    { name: 'the webshops that are not open', filter: { $not: openWebshopsFilter }, descriptions: ['Nu open is Nee'] },
    { name: 'the default filter and another filter', filter: { $and: [openWebshopsFilter, nameFilter] }, descriptions: ['Nu open is Ja', 'Naam bevat concert'] },
    { name: 'only the status', filter: { status: { $in: [WebshopStatus.Open] } }, descriptions: ['Status is Open'] },
])('reads $name as separate filters and builds the same filter again', ({ filter, descriptions }) => {
    const uiFilter = getRootBuilder().fromStoredFilter(filter);

    expect(uiFilter.filters.map(f => f.description.replace(/\s+/g, ' ').trim())).toEqual(descriptions);
    expect(uiFilter.build()).toEqual(filter);
});

test('choosing both Ja and Nee shows all webshops', () => {
    const builder = getRootBuilder().builders.find(b => b.name === 'Nu open') as MultipleChoiceFilterBuilder;
    const filter = builder.create();
    filter.selectedOptions = [...builder.multipleChoiceOptions];

    expect(filter.build()).toBeNull();
});
