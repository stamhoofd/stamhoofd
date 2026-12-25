import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Platform } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent } from 'vue';
import { DateFilterBuilder, DateUIFilter } from '../DateUIFilter';
import type { GroupUIFilterBuilder } from '../GroupUIFilter';
import type { UIFilterBuilder } from '../UIFilter';
import { useGetPlatformMembershipsUIFilterBuilders } from './platform-memberships';

function createRoot() {
    let builders: UIFilterBuilder[] = [];
    render(defineComponent({
        setup() {
            builders = useGetPlatformMembershipsUIFilterBuilders().getPlatformMembershipsUIFilterBuilders();
            return () => null;
        },
    }), {
        global: { provide: { $context: new SessionContext(null, Platform.create({})) } },
    });
    return builders[0] as GroupUIFilterBuilder;
}

test('Vervaldatum filters on the field of the API and appears once in the list of filters', () => {
    const creatable = createRoot().creatableBuilderGroups.flatMap(group => group.builders).filter(b => b.name === $t('%1J7'));

    expect(creatable).toHaveLength(1);
    expect(creatable[0]).toBeInstanceOf(DateFilterBuilder);
    expect(creatable[0].create().build()).toEqual({ expireDate: { $gt: expect.any(Date) } });
});

test('still reads Vervaldatum from a URL with the previous key', () => {
    const [read] = createRoot().fromStoredFilter({ expiredDate: { $gt: new Date(2026, 11, 31) } }).filters;

    expect(read).toBeInstanceOf(DateUIFilter);
    expect(read.build()).toEqual({ expiredDate: { $gt: expect.any(Date) } });
});
