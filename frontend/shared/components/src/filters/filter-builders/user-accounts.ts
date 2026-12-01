import { FilterWrapperMarker } from '@stamhoofd/structures';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilterBuilders } from '../UIFilter';
import { simpleBooleanFilterFactory } from './helpers';
import { useGetOrganizationUIFilterBuilders } from './organizations';

export function useGetUserAccountUIFilterBuilders() {
    const { getOrganizationUIFilterBuilders } = useGetOrganizationUIFilterBuilders({ onlyBaseFilters: true });

    const getUserAccountUIFilterBuilders = (): UIFilterBuilders => {
        const optionNames = {
            true: $t('%wo'),
            false: $t('%18s'),
        };

        const builders: UIFilterBuilders = [
            new StringFilterBuilder({
                name: $t('%1Os'),
                key: 'name',
            }),

            new StringFilterBuilder({
                name: $t('%1FK'),
                key: 'email',
            }),

            simpleBooleanFilterFactory({
                name: $t('Rechten bij een vereniging'),
                optionNames,
                filterIfTrue: { hasOrganizationPermissions: true },
            }),

            simpleBooleanFilterFactory({
                name: $t('Rechten in het administratieportaal'),
                optionNames,
                filterIfTrue: { hasPlatformPermissions: true },
            }),
        ];

        if (STAMHOOFD.userMode === 'platform') {
            builders.push(
                simpleBooleanFilterFactory({
                    name: $t('Nationale functies'),
                    optionNames,
                    filterIfTrue: { hasPlatformResponsibilities: true },
                }),
            );
        } else {
            // Accounts only belong to an organization in organization mode
            builders.push(
                new GroupUIFilterBuilder({
                    name: $t('%1PI'),
                    builders: getOrganizationUIFilterBuilders().slice(1),
                    wrapper: {
                        organization: {
                            $elemMatch: FilterWrapperMarker,
                        },
                    },
                }),
            );
        }

        builders.unshift(new GroupUIFilterBuilder({ builders }));

        return builders;
    };

    return { getUserAccountUIFilterBuilders };
}
