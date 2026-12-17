import type { PrivateWebshop, WebshopPreview } from '@stamhoofd/structures';
import { CheckoutMethodType, CheckoutMethodTypeHelper, FilterWrapperMarker, OrderStatus, OrderStatusHelper, Webshop } from '@stamhoofd/structures';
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
import { getFilterBuildersForRecordCategories } from './record-categories';
import { NumberFilterFormat } from '#filters/NumberFilterFormat.ts';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant.ts';

/**
 * OrderStatusHelper.getColor returns the legacy style class names ('info', 'secundary'), which are named differently in STIcon.
 */
function getOrderStatusIconColor(status: OrderStatus): IconVariant {
    const color = OrderStatusHelper.getColor(status);
    switch (color) {
        case 'info':
            return 'primary';
        case 'secundary':
            return 'secondary';
        case 'tertiary':
        case 'success':
        case 'error':
            return color;
    }
    return 'error';
}

export function getWebshopOrderUIFilterBuilders(preview: PrivateWebshop | WebshopPreview) {
    const builders: UIFilterBuilders = [
        new NumberFilterBuilder({
            name: '#',
            key: 'number',
        }),
        new MultipleChoiceFilterBuilder({
            name: $t('%1A'),
            options: Object.values(OrderStatus)
                .filter(s => s !== OrderStatus.Deleted)
                .map((status) => {
                    return new MultipleChoiceUIFilterOption(Formatter.capitalizeFirstLetter(OrderStatusHelper.getName(status)), status, {
                        icon: OrderStatusHelper.getIcon(status),
                        color: getOrderStatusIconColor(status),
                    });
                }),
            wrapper: {
                status: {
                    $in: FilterWrapperMarker,
                },
            },
        }),
        new StringFilterBuilder({
            name: $t('%1Os'),
            key: 'name',
        }),
        new StringFilterBuilder({
            name: $t('%1FK'),
            key: 'email',
        }),
    ];

    if (preview.meta.customerSettings.phone !== CustomerFieldRequirement.Disabled) {
        builders.push(new StringFilterBuilder({
            name: $t('%wD'),
            key: 'phone',
        }));
    }

    builders.push(simpleMultipleChoiceFilterFactory({
        name: $t('%M6'),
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
                    amountToPay: {
                        $lt: 0,
                    },
                },
            },
        ],
    }));

    builders.push(getPaymentGroupFilterBuilder());

    if (preview.meta.checkoutMethods.length > 1) {
        builders.push(new MultipleChoiceFilterBuilder({
            name: $t('%1Mf'),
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
            key: 'validAt',
        }),
        new NumberFilterBuilder({
            name: $t('%1JL'),
            key: 'totalPrice',
            type: NumberFilterFormat.Currency,
        }),
        new NumberFilterBuilder({
            name: $t('%M4'),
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
                key: 'timeSlotDate',
            }));
    }

    if (timeCount > 1) {
        // todo: change sort of timeSlotTime => should take start time into account => composite key or generated index maybe?
        // todo: maybe group
        builders.push(
            new NumberFilterBuilder({
                name: $t('%cF'),
                key: 'timeSlotEndTime',
                type: NumberFilterFormat.TimeMinutes,
            }));

        builders.push(
            new NumberFilterBuilder({
                name: $t('%cG'),
                key: 'timeSlotStartTime',
                type: NumberFilterFormat.TimeMinutes,
            }));
    }

    builders.push(new StringFilterBuilder({
        key: 'code',
        name: $t('%1MX'),
        wrapper: {
            discountCodes: FilterWrapperMarker,
        },
    }));

    if (preview.hasTickets) {
        builders.push(new MultipleChoiceFilterBuilder({
            name: $t('%1MY'),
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
        }));

        if (!preview.hasSingleTickets) {
            builders.push(new NumberFilterBuilder({
                name: $t('%1Me'),
                key: 'ticketCount',

            }));
        }
    }

    if (preview instanceof Webshop) {
        builders.push(getCartFilterBuilder(preview));
    }

    // Also include complex filters
    builders.push(...getFilterBuildersForRecordCategories(preview.meta.allRecordCategories));

    const groupFilter = new GroupUIFilterBuilder({ builders });

    return [groupFilter, ...builders];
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
        description: $t('%1Pv'),
        builders: paymentFilterBuilders,
        wrapper: {
            payments: {
                $elemMatch: FilterWrapperMarker,
            },
        },
    });
}
