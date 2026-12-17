import { FilterWrapperMarker } from '@stamhoofd/structures';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilterBuilders } from '../UIFilter';
import { simpleBooleanFilterFactory } from './helpers';
import { useGetOrganizationUIFilterBuilders } from './organizations';

export function useGetUserAccountUIFilterBuilders() {
    const { getOrganizationUIFilterBuilderGroups } = useGetOrganizationUIFilterBuilders({ onlyBaseFilters: true });

    const getUserAccountUIFilterBuilders = (): UIFilterBuilders => {
        const optionNames = {
            true: $t('%wo'),
            false: $t('%18s'),
        };

        const builders: UIFilterBuilders = [
            new StringFilterBuilder({
                name: $t('%1Os'),
                icon: 'text-style',
                key: 'name',
            }),

            new StringFilterBuilder({
                name: $t('%1FK'),
                icon: 'email',
                key: 'email',
            }),

            simpleBooleanFilterFactory({
                name: $t('%a9n'),
                icon: 'user-admin-layer-1',
                optionNames,
                filterIfTrue: { hasOrganizationPermissions: true },
            }),

            simpleBooleanFilterFactory({
                name: $t('%a9l'),
                icon: 'user-admin-layer-1',
                optionNames,
                filterIfTrue: { hasPlatformPermissions: true },
            }),
        ];

        if (STAMHOOFD.userMode === 'platform') {
            builders.push(
                simpleBooleanFilterFactory({
                    name: $t('%aAB'),
                    icon: 'user-admin-layer-1',
                    optionNames,
                    filterIfTrue: { hasPlatformResponsibilities: true },
                }),
            );
        } else {
            // Accounts only belong to an organization in organization mode
            builders.push(
                new GroupUIFilterBuilder({
                    name: $t('%1PI'),
                    icon: 'links',
                    builderGroups: getOrganizationUIFilterBuilderGroups(),
                    wrapper: {
                        organization: {
                            $elemMatch: FilterWrapperMarker,
                        },
                    },
                }),
            );
        }

        const root = new GroupUIFilterBuilder({ icon: 'category', builders });
        return [root, ...root.builders];
    };

    return { getUserAccountUIFilterBuilders };
}
