import type { StamhoofdFilter } from '@stamhoofd/structures';
import { DocumentStatus, DocumentStatusHelper, FilterWrapperMarker } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { useAppContext } from '#context/appContext.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { DateFilterBuilder } from '../DateUIFilter';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilter, UIFilterBuilder } from '../UIFilter';
import { simpleBooleanFilterFactory } from './helpers';

const deletedFilter: StamhoofdFilter = { deletedAt: { $neq: null } };

/**
 * Deleted templates are hidden unless the admin removes this filter
 */
export const notDeletedDocumentTemplatesFilter: StamhoofdFilter = { $not: deletedFilter };

export function useDocumentTemplateUIFilterBuilders(): [GroupUIFilterBuilder, ...UIFilterBuilder[]] {
    const app = useAppContext();
    const auth = useAuth();
    // The API refuses these filters on the documents of other organizations without full access
    const canFilterOnDetails = app !== 'admin' || auth.hasPlatformFullAccess();

    const all: UIFilterBuilder<UIFilter>[] = [
        ...(canFilterOnDetails
            ? [new StringFilterBuilder({
                    name: $t('%1Os'),
                    icon: 'text-style',
                    key: 'name',
                })]
            : []),
        new NumberFilterBuilder({
            name: $t('%1Ic'),
            icon: 'calendar',
            key: 'year',
        }),
        new MultipleChoiceFilterBuilder({
            name: $t('%1LP'),
            icon: 'label',
            options: [
                new MultipleChoiceUIFilterOption(
                    $t('%xX'),
                    'fiscal',
                ),
                new MultipleChoiceUIFilterOption(
                    $t('%yB'),
                    'participation',
                ),
            ],
            wrapper: {
                type: {
                    $in: FilterWrapperMarker,
                },
            },
        }),
        ...(canFilterOnDetails
            ? [new DateFilterBuilder({
                    name: $t('%1JJ'),
                    icon: 'calendar',
                    key: 'createdAt',
                })]
            : []),
        new MultipleChoiceFilterBuilder({
            name: $t('%17'),
            icon: 'flag',
            options: Object.values(DocumentStatus)
                .filter(status => [DocumentStatus.Draft, DocumentStatus.Published].includes(status))
                .map((status) => {
                    return new MultipleChoiceUIFilterOption(
                        Formatter.capitalizeFirstLetter(DocumentStatusHelper.getName(status)),
                        status,
                    );
                }),
            wrapper: {
                status: {
                    $in: FilterWrapperMarker,
                },
            },
        }),
        new MultipleChoiceFilterBuilder({
            name: $t('%ZbW'),
            icon: 'sync',
            options: [
                new MultipleChoiceUIFilterOption($t('%wo'), 1),
                new MultipleChoiceUIFilterOption($t('%18s'), 0),
            ],
            wrapper: {
                updatesEnabled: {
                    $in: FilterWrapperMarker,
                },
            },
        }),
        simpleBooleanFilterFactory({
            name: $t('%1FX'),
            icon: 'trash',
            optionNames: {
                true: $t('%wo'),
                false: $t('%18s'),
            },
            filterIfTrue: deletedFilter,
        }),
    ];

    if (app === 'admin') {
        all.push(
            new MultipleChoiceFilterBuilder({
                name: $t('%Bb'),
                icon: 'lock',
                options: [
                    new MultipleChoiceUIFilterOption($t('%wo'), 1),
                    new MultipleChoiceUIFilterOption($t('%18s'), 0),
                ],
                wrapper: {
                    isLocked: {
                        $in: FilterWrapperMarker,
                    },
                },
            }),
        );
    }

    const root = new GroupUIFilterBuilder({
        icon: 'category',
        builders: all,
    });
    return [root, ...root.builders];
}
