import { NumberFilterFormat } from '#filters/NumberFilterFormat.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import type { WrapperFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker, PaymentMethod, PaymentMethodHelper, PaymentStatus, PaymentStatusHelper, PaymentType, PaymentTypeHelper, getApplicableBalanceItemTypes, getBalanceItemTypeName, unwrapFilter, wrapFilter } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { DateFilterBuilder } from '../DateUIFilter';
import { getCustomerUIFilterBuilder, useBalanceItemRelationFilterBuilders } from '../filterBuilders';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { RelationFilterBuilder } from '../RelationUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilterBuilders } from '../UIFilter';
import { useOrganizationsRelationFetcher } from '../relation-fetchers/organizations';
import { useGetOrganizationUIFilterBuilders } from './organizations';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useFeatureFlag } from '#hooks/useFeatureFlag.ts';
import { getPaymentMethodVisual, getPaymentStatusStyle } from '#payments/paymentIcons.ts';

export class PaymentFilterBuilders {
    static get method() {
        return new MultipleChoiceFilterBuilder({
            name: $t('%M7'),
            icon: 'card',
            options: Object.values(PaymentMethod).filter(m => m !== PaymentMethod.AccountDeductions).map((method) => {
                return new MultipleChoiceUIFilterOption(PaymentMethodHelper.getNameCapitalized(method), method, getPaymentMethodVisual(method));
            }),
            wrapper: {
                method: {
                    $in: FilterWrapperMarker,
                },
            },
        });
    }

    static get methodForMembershipOrganization() {
        return new MultipleChoiceFilterBuilder({
            name: $t('%M7'),
            icon: 'card',
            options: Object.values(PaymentMethod).map((method) => {
                return new MultipleChoiceUIFilterOption(PaymentMethodHelper.getNameCapitalized(method), method, getPaymentMethodVisual(method));
            }),
            wrapper: {
                method: {
                    $in: FilterWrapperMarker,
                },
            },
        });
    }

    /**
     * Pending and created payments have the same name, so they are one choice (the Pending option) that filters on both.
     * A filter on only one of them also reads back as that choice.
     */
    static get status() {
        const wrapper: WrapperFilter = { status: { $in: FilterWrapperMarker } };
        const getStatuses = (option: PaymentStatus) => option === PaymentStatus.Pending ? [PaymentStatus.Pending, PaymentStatus.Created] : [option];
        const getOption = (status: PaymentStatus) => status === PaymentStatus.Created ? PaymentStatus.Pending : status;

        return new MultipleChoiceFilterBuilder({
            name: $t('%1A'),
            icon: 'flag',
            options: Object.values(PaymentStatus).filter(s => s !== PaymentStatus.Created).map((status) => {
                return new MultipleChoiceUIFilterOption(PaymentStatusHelper.getNameCapitalized(status), status, getPaymentStatusStyle(status));
            }),
            wrapFilter: (chosen) => {
                const options = (Array.isArray(chosen) ? chosen : [chosen]) as PaymentStatus[];
                return wrapFilter(options.flatMap(getStatuses), wrapper);
            },
            unwrapFilter: (filter) => {
                const result = unwrapFilter(filter, wrapper);
                if (!result.match || result.leftOver || !Array.isArray(result.markerValue)) {
                    return null;
                }
                return [...new Set((result.markerValue as PaymentStatus[]).map(getOption))];
            },
        });
    }

    static get invoiced() {
        return new MultipleChoiceFilterBuilder({
            name: $t('%1JO'),
            icon: 'receipt',
            options: [
                new MultipleChoiceUIFilterOption($t('%1JB'), null),
            ],
            wrapper: {
                invoiceId: FilterWrapperMarker,
            },
        });
    }

    static get settlements() {
        return new MultipleChoiceFilterBuilder({
            name: $t('%ZkA'),
            icon: 'bank',
            options: [
                new MultipleChoiceUIFilterOption($t('%ZkA'), {
                    settlements: {
                        $elemMatch: {},
                    },
                }),
                new MultipleChoiceUIFilterOption($t('%Zjn'), {
                    $not: {
                        settlements: {
                            $elemMatch: {},
                        },
                    },
                }),
            ],
            wrapper: FilterWrapperMarker,
        });
    }

    static get type() {
        return new MultipleChoiceFilterBuilder({
            name: $t('%1LP'),
            icon: 'label',
            options: Object.values(PaymentType).map((type) => {
                return new MultipleChoiceUIFilterOption(Formatter.capitalizeFirstLetter(PaymentTypeHelper.getName(type)), type, { icon: PaymentTypeHelper.getIcon(type) });
            }),
            wrapper: {
                type: {
                    $in: FilterWrapperMarker,
                },
            },
        });
    }

    static get price() {
        return new NumberFilterBuilder({
            name: $t('%1IP'),
            icon: 'card',
            type: NumberFilterFormat.Currency,
            key: 'price',
        });
    }

    static get paidAt() {
        return new DateFilterBuilder({
            name: $t('%1Jb'),
            icon: 'calendar',
            key: 'paidAt',
        });
    }

    static get createdAt() {
        return new DateFilterBuilder({
            name: $t('%1Jc'),
            icon: 'calendar',
            key: 'createdAt',
        });
    }

    static get transferDescription() {
        return new StringFilterBuilder({
            name: $t('%ox'),
            icon: 'text-style',
            key: 'transferDescription',
        });
    }
}

export function usePaymentsUIFilterBuilders() {
    const organization = useOrganization();
    const platform = usePlatform();
    const getRelationFilterBuilders = useBalanceItemRelationFilterBuilders();
    const organizationsRelationFetcher = useOrganizationsRelationFetcher();
    const { getOrganizationUIFilterBuilderGroups } = useGetOrganizationUIFilterBuilders({ onlyBaseFilters: true });
    const hasSettlementsFlag = useFeatureFlag()('settlements');

    const balanceItemRegistrationWrapper: WrapperFilter = {
        balanceItem: {
            registration: FilterWrapperMarker,
        },
    };
    const balanceItemOrderWrapper: WrapperFilter = {
        balanceItem: {
            order: FilterWrapperMarker,
        },
    };

    const balanceItemRelation = new GroupUIFilterBuilder({
        name: $t('%Ly'),
        icon: 'links',
        description: $t('Op basis van de betaalde items'),
        builderGroups: [
            {
                builders: [
                    new MultipleChoiceFilterBuilder({
                        name: $t('%1B'),
                        icon: 'label',
                        options: getApplicableBalanceItemTypes(organization.value, platform.value).map(type => new MultipleChoiceUIFilterOption(getBalanceItemTypeName(type), type)),
                        wrapper: {
                            balanceItem: {
                                type: {
                                    $in: FilterWrapperMarker,
                                },
                            },
                        },
                    }),
                ],
            },
            { builders: getRelationFilterBuilders({ registrationWrapper: balanceItemRegistrationWrapper, orderWrapper: balanceItemOrderWrapper }) },
        ],
        wrapper: { balanceItemPayments: FilterWrapperMarker } as WrapperFilter,
    });

    const statusBuilders: UIFilterBuilders = [
        (!organization.value || organization.value.id === platform.value.membershipOrganizationId) && STAMHOOFD.userMode === 'organization' ? PaymentFilterBuilders.methodForMembershipOrganization : PaymentFilterBuilders.method,
        PaymentFilterBuilders.status,
        PaymentFilterBuilders.type,
    ];

    if (organization.value && organization.value.meta.invoicesEnabled) {
        statusBuilders.push(PaymentFilterBuilders.invoiced);
    }

    if (hasSettlementsFlag) {
        statusBuilders.push(PaymentFilterBuilders.settlements);
    }

    const relations: UIFilterBuilders = [
        getCustomerUIFilterBuilder(),
        balanceItemRelation,
    ];

    if (!organization.value || organization.value.id === platform.value.membershipOrganizationId) {
        // Also allow to specifically select organizations
        const organizationRelationFilter = new RelationFilterBuilder({
            name: $t('%1PI'),
            icon: 'company',
            key: 'id',
            wrapper: FilterWrapperMarker,
            relationFetcher: organizationsRelationFetcher,
        });

        relations.push(new GroupUIFilterBuilder({
            name: $t('%ZZv'),
            icon: 'links',
            builderGroups: [
                { builders: [organizationRelationFilter] },
                ...getOrganizationUIFilterBuilderGroups(),
            ],
            wrapper: { payingOrganization: FilterWrapperMarker } as WrapperFilter,
        }));
    }

    const root = new GroupUIFilterBuilder({
        icon: 'category',
        builderGroups: [
            { builders: statusBuilders },
            {
                builders: [
                    PaymentFilterBuilders.price,
                    PaymentFilterBuilders.paidAt,
                    PaymentFilterBuilders.createdAt,
                ],
            },
            { builders: [PaymentFilterBuilders.transferDescription] },
            { title: $t('%HQ'), builders: relations },
        ],
    });
    return [root, ...root.builders];
};
