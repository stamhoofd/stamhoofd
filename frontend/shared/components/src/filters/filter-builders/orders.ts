import type { PrivateWebshop, WebshopPreview } from '@stamhoofd/structures';
import { CheckoutMethodType, CheckoutMethodTypeHelper, FilterWrapperMarker, OrderStatus, Webshop } from '@stamhoofd/structures';
import { CustomerFieldRequirement } from '@stamhoofd/structures/webshops/CustomerFieldRequirement.js';
import { Formatter } from '@stamhoofd/utility';
import { DateFilterBuilder } from '../DateUIFilter';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterMode, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilterBuilders } from '../UIFilter';
import { getCartFilterBuilder } from './checkout';
import { simpleMultipleChoiceFilterFactory } from './helpers';
import { PaymentFilterBuilders } from './payments';
import { getFilterBuilderGroupsForRecordCategories } from './record-categories';
import { NumberFilterFormat } from '#filters/NumberFilterFormat.ts';
import { orderStatusGroup } from '#webshops/orderListMetadata';

export function getWebshopOrderUIFilterBuilders(preview: PrivateWebshop | WebshopPreview) {
    const builders: UIFilterBuilders = [
        new NumberFilterBuilder({
            name: $t('%xA'),
            icon: 'ol',
            key: 'number',
        }),
        new MultipleChoiceFilterBuilder({
            name: $t('%1A'),
            icon: 'flag',
            options: Object.values(OrderStatus)
                .filter(s => s !== OrderStatus.Deleted)
                .map((status) => {
                    return new MultipleChoiceUIFilterOption(Formatter.capitalizeFirstLetter(orderStatusGroup.getName(status)), status, orderStatusGroup.getStyle(status));
                }),
            wrapper: {
                status: {
                    $in: FilterWrapperMarker,
                },
            },
        }),
    ];

    const customerData: UIFilterBuilders = [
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
    ];

    if (preview.meta.customerSettings.phone !== CustomerFieldRequirement.Disabled) {
        customerData.push(new StringFilterBuilder({
            name: $t('%wD'),
            icon: 'smartphone',
            keywords: [$t('%aFA')],
            key: 'phone',
        }));
    }

    builders.push(simpleMultipleChoiceFilterFactory({
        name: $t('%M6'),
        icon: 'card',
        filterMode: MultipleChoiceUIFilterMode.Or,
        options: [
            {
                name: $t('%1Py'),
                value: 0,
                filter: {
                    $or: [
                        {
                            status: {
                                $in: [OrderStatus.Canceled, OrderStatus.Deleted],
                            },
                        },
                        {
                            amountToPay: {
                                $lte: 0,
                            },
                        },
                    ],
                },
            },
            {
                name: $t('%1Ps'),
                value: 1,
                filter: {
                    status: {
                        $not: {
                            $in: [OrderStatus.Canceled, OrderStatus.Deleted],
                        },
                    },
                    amountToPay: {
                        $gt: 0,
                    },
                },
            },
            {
                name: $t('%10b'),
                value: 2,
                filter: {
                    // Not amountToPay: that ignores that nothing has to be paid for a canceled order
                    openBalance: {
                        $lt: 0,
                    },
                },
                legacyFilter: {
                    amountToPay: {
                        $lt: 0,
                    },
                },
            },
        ],
    }));

    const relations: UIFilterBuilders = [getPaymentGroupFilterBuilder()];

    if (preview.meta.checkoutMethods.length > 1) {
        builders.push(new MultipleChoiceFilterBuilder({
            name: $t('%1Mf'),
            icon: 'box',
            options: preview.meta.checkoutMethods.map((checkoutMethod) => {
                const name = Formatter.capitalizeFirstLetter(`${CheckoutMethodTypeHelper.getName(checkoutMethod.type)}: ${checkoutMethod.name}`);
                return new MultipleChoiceUIFilterOption(name, checkoutMethod.id);
            }),
            wrapper: {
                checkoutMethodId: { $in: FilterWrapperMarker },
            },
        }));
    }

    builders.push(
        new DateFilterBuilder({
            name: $t('%cB'),
            icon: 'calendar',
            key: 'validAt',
        }),
        new NumberFilterBuilder({
            name: $t('%1JL'),
            icon: 'card',
            key: 'totalPrice',
            type: NumberFilterFormat.Currency,
        }),
        new NumberFilterBuilder({
            name: $t('%M4'),
            icon: 'basket',
            key: 'amount',
        }),
    );

    const timeCount = Formatter.uniqueArray(preview.meta.checkoutMethods.flatMap(method => method.timeSlots.timeSlots).map(t => t.timeRangeString())).length;
    const dateCount = Formatter.uniqueArray(preview.meta.checkoutMethods.flatMap(method => method.timeSlots.timeSlots).map(t => t.dateString())).length;

    const hasDelivery = preview.meta.checkoutMethods.some(method => method.type === CheckoutMethodType.Delivery);

    // Count checkoutmethods that are not delivery
    const nonDeliveryCount = preview.meta.checkoutMethods.filter(method => method.type !== CheckoutMethodType.Delivery).length;

    if (dateCount > 1) {
        builders.push(
            new DateFilterBuilder({
                name: (hasDelivery && nonDeliveryCount > 0) ? $t('%cC') : (hasDelivery ? $t('%cD') : $t('%cE')),
                icon: 'calendar',
                key: 'timeSlotDate',
            }));
    }

    if (timeCount > 1) {
        // todo: change sort of timeSlotTime => should take start time into account => composite key or generated index maybe?
        // todo: maybe group
        builders.push(
            new NumberFilterBuilder({
                name: $t('%cF'),
                icon: 'clock',
                key: 'timeSlotEndTime',
                type: NumberFilterFormat.TimeMinutes,
            }));

        builders.push(
            new NumberFilterBuilder({
                name: $t('%cG'),
                icon: 'clock',
                key: 'timeSlotStartTime',
                type: NumberFilterFormat.TimeMinutes,
            }));
    }

    builders.push(new StringFilterBuilder({
        key: 'code',
        name: $t('%1MX'),
        icon: 'gift',
        wrapper: {
            discountCodes: FilterWrapperMarker,
        },
    }));

    if (preview.hasTickets) {
        builders.push(new MultipleChoiceFilterBuilder({
            name: $t('%1MY'),
            icon: 'qr-code',
            options: preview.hasSingleTickets
                ? [
                        new MultipleChoiceUIFilterOption($t('%1MZ'), 'none'),
                        new MultipleChoiceUIFilterOption($t('%V1'), 'all'),

                    ]
                : [
                        new MultipleChoiceUIFilterOption($t('%1Ma'), 'none'),
                        new MultipleChoiceUIFilterOption($t('%1Mb'), 'partial'),
                        new MultipleChoiceUIFilterOption($t('%1Mc'), 'all'),
                    ],
            wrapper: {
                ticketScanStatus: {
                    $in: FilterWrapperMarker,
                },
            },
        }));

        builders.push(new DateFilterBuilder({
            key: 'ticketScannedAt',
            name: $t('%1Md'),
            icon: 'clock',
        }));

        if (!preview.hasSingleTickets) {
            builders.push(new NumberFilterBuilder({
                name: $t('%1Me'),
                icon: 'ticket',
                key: 'ticketCount',

            }));
        }
    }

    if (preview instanceof Webshop) {
        relations.push(getCartFilterBuilder(preview));
    }

    const root = new GroupUIFilterBuilder({
        icon: 'category',
        builderGroups: [
            { builders },
            { title: $t('%ZlW'), builders: customerData },
            ...getFilterBuilderGroupsForRecordCategories(preview.meta.allRecordCategories),
            { title: $t('%HQ'), builders: relations },
        ],
    });
    return [root, ...root.builders];
}

function getPaymentGroupFilterBuilder() {
    const paymentFilterBuilders: UIFilterBuilders = [
        PaymentFilterBuilders.paidAt,
        PaymentFilterBuilders.method,
        PaymentFilterBuilders.price,
        PaymentFilterBuilders.transferDescription,
    ];

    return new GroupUIFilterBuilder({
        name: $t('%1Pr'),
        icon: 'links',
        description: $t('%aGJ'),
        builders: paymentFilterBuilders,
        wrapper: {
            payments: {
                $elemMatch: FilterWrapperMarker,
            },
        },
    });
}
