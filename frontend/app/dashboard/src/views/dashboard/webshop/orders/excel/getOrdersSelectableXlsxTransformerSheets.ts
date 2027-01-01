import type { CellValue } from '@stamhoofd/excel-writer/core';
import type { SelectableXlsxTransformerColumn } from '@stamhoofd/frontend-excel-export/SelectableXlsxTransformerColumn';
import type { SelectableXlsxTransformerSheet } from '@stamhoofd/frontend-excel-export/SelectableXlsxTransformerSheet';
import type { Organization, PrivateOrder, PrivateOrderWithTickets, Product, TicketPublicPrivate, Webshop } from '@stamhoofd/structures';
import { CartItem, CartItemOption, CheckoutMethodType, Gender, getGenderName, OrderStatusHelper, PaymentMethodHelper, ProductType, RecordCategory, RecordType, ReservedSeat, TicketPublic } from '@stamhoofd/structures';
import { DataValidator, Formatter, Sorter } from '@stamhoofd/utility';

type OrderLineRow = {
    order: PrivateOrder;
    item: CartItem;
};

/**
 * The categories used to group the columns. Getters, because the translations can only be
 * read at runtime. The categories of the answers are the record categories of the webshop itself.
 */
const columnCategories = {
    get order() {
        return $t('%W6');
    },
    get customer() {
        return $t('%1J1');
    },
    get questions() {
        return $t('%ZeZ');
    },
    get item() {
        return $t('%Sc');
    },
    get participant() {
        return $t('%Zzm');
    },
    get checkout() {
        return $t('%Zeq');
    },
    get price() {
        return $t('%1IP');
    },
    get payment() {
        return $t('%ZfL');
    },
    get orderedItems() {
        return $t('%Zf8');
    },
    get ticket() {
        return $t('%Zee');
    },
    get scanning() {
        return $t('%lF');
    },
    get qrCode() {
        return $t('%Zf9');
    },
    get priceChoices() {
        return $t('%Sd');
    },
    get options() {
        return $t('%Zf3');
    },
};

function currencyStyle() {
    return {
        numberFormat: {
            formatCode: '€0.00',
        },
    };
}

function integerStyle() {
    return {
        numberFormat: {
            formatCode: '0',
        },
    };
}

function cartItemGroupingString(item: CartItem) {
    let name = item.product.name.toString();

    if (item.product.prices.length > 1) {
        name += ' - ' + item.productPrice.name;
    }
    for (const option of item.options) {
        name += ' - ' + option.option.name;
    }

    return name;
}

/**
 * Helper for a selectable column that maps to exactly one Excel column.
 */
function singleColumnGroup<R>(data: {
    id: string;
    name: string;
    description?: string;
    category?: string;
    enabled?: boolean;
    width?: number;
    getValue: (row: R) => CellValue;
}): SelectableXlsxTransformerColumn<R> {
    return {
        id: data.id,
        name: data.name,
        description: data.description,
        category: data.category,
        enabled: data.enabled,
        columns: [{
            id: data.id,
            name: data.name,
            width: data.width ?? 0, // 0 = automatic width based on the column name
            getValue: data.getValue,
        }],
    };
}

/**
 * Columns are grouped per category, in the order the categories first occur. The Excel category row
 * merges consecutive columns of the same category, so the columns of one category have to stay together.
 */
function groupColumnsByCategory<R>(groups: SelectableXlsxTransformerColumn<R>[]): SelectableXlsxTransformerColumn<R>[] {
    const byCategory = new Map<string, SelectableXlsxTransformerColumn<R>[]>();

    for (const group of groups) {
        const category = group.category ?? '';
        const existing = byCategory.get(category);

        if (existing) {
            existing.push(group);
        } else {
            byCategory.set(category, [group]);
        }
    }

    return [...byCategory.values()].flat();
}

function getCheckoutTypeString(order: PrivateOrder): string {
    if (order.data.checkoutMethod?.type === CheckoutMethodType.Takeout) {
        return $t('%xG');
    }
    if (order.data.checkoutMethod?.type === CheckoutMethodType.OnSite) {
        return $t('%VY');
    }
    if (order.data.checkoutMethod?.type === CheckoutMethodType.Delivery) {
        return $t('%xH', { name: order.data.checkoutMethod.name.length > 0 ? '(' + order.data.checkoutMethod.name + ')' : '' });
    }
    return '/';
}

function getCheckoutAddressString(order: PrivateOrder): string {
    if (order.data.checkoutMethod?.type === CheckoutMethodType.Takeout || order.data.checkoutMethod?.type === CheckoutMethodType.OnSite) {
        return order.data.checkoutMethod.name.toString();
    }
    if (order.data.checkoutMethod?.type === CheckoutMethodType.Delivery) {
        return order.data.address?.toString() ?? '??';
    }
    return '/';
}

/**
 * Base order columns (order number, date and customer details), shared by the
 * 'orderLines' and 'orders' sheets.
 */
function getOrderDetailGroups<R>(getOrder: (row: R) => PrivateOrder): SelectableXlsxTransformerColumn<R>[] {
    return [
        singleColumnGroup<R>({
            id: 'number',
            name: $t('%xA'),
            category: columnCategories.order,
            getValue: row => ({
                value: getOrder(row).number ?? 0,
                style: integerStyle(),
            }),
        }),
        singleColumnGroup<R>({
            id: 'createdAt',
            name: $t('%cB'),
            category: columnCategories.order,
            getValue: row => ({
                value: getOrder(row).createdAt,
                style: {
                    numberFormat: {
                        formatCode: 'dd/mm/yyyy hh:mm',
                    },
                },
            }),
        }),
        singleColumnGroup<R>({
            id: 'customer.firstName',
            name: $t('%1MT'),
            category: columnCategories.customer,
            getValue: row => ({ value: getOrder(row).data.customer.firstName }),
        }),
        singleColumnGroup<R>({
            id: 'customer.lastName',
            name: $t('%1MU'),
            category: columnCategories.customer,
            getValue: row => ({ value: getOrder(row).data.customer.lastName }),
        }),
        singleColumnGroup<R>({
            id: 'customer.email',
            name: $t('%xB'),
            category: columnCategories.customer,
            getValue: row => ({ value: getOrder(row).data.customer.email }),
        }),
        singleColumnGroup<R>({
            id: 'customer.phone',
            name: $t('%18Z'),
            category: columnCategories.customer,
            getValue: row => ({ value: getOrder(row).data.customer.phone }),
        }),
        singleColumnGroup<R>({
            id: 'customer.birthDay',
            name: $t('%17w'),
            category: columnCategories.customer,
            getValue: (row) => {
                const birthDay = getOrder(row).data.customer.birthDay;
                if (!birthDay) {
                    return { value: '' };
                }
                return {
                    value: birthDay,
                    style: {
                        numberFormat: {
                            formatCode: 'dd/mm/yyyy',
                        },
                    },
                };
            },
        }),
        singleColumnGroup<R>({
            id: 'customer.gender',
            name: $t('%Zd4'),
            category: columnCategories.customer,
            getValue: (row) => {
                const gender = getOrder(row).data.customer.gender;
                return { value: gender === Gender.Other ? '' : getGenderName(gender) };
            },
        }),
        singleColumnGroup<R>({
            id: 'customer.address',
            name: $t('%Zew'),
            description: $t('%Zei'),
            category: columnCategories.customer,
            getValue: row => ({ value: getOrder(row).data.customer.address?.toString() ?? '' }),
        }),
    ];
}

/**
 * Order level answers: custom order fields (legacy) and record answers.
 * Deleted fields and records that still have answers in the exported orders are included as well.
 */
function getAnswerGroups<R>(webshop: Webshop, orders: PrivateOrder[], getOrder: (row: R) => PrivateOrder): SelectableXlsxTransformerColumn<R>[] {
    const groups: SelectableXlsxTransformerColumn<R>[] = [];
    const fieldIds = new Set<string>();
    const recordIds = new Set<string>();

    // Files and images cannot be represented in a spreadsheet cell
    const isExportable = (record: { type: RecordType; excelColumns: unknown[] }) => record.type !== RecordType.File && record.type !== RecordType.Image && record.excelColumns.length > 0;

    const addRecordGroup = (recordId: string, recordName: string, category: string, excelColumns: { name: string; width?: number; defaultCategory?: string }[]) => {
        groups.push({
            id: `recordAnswers.${recordId}`,
            name: recordName,
            category,
            columns: excelColumns.map((column, index) => ({
                id: `recordAnswers.${recordId}.${index}`,
                name: column.defaultCategory ? (column.defaultCategory + ' - ' + column.name) : column.name,
                defaultCategory: recordName,
                width: 0,
                getValue: (row: R) => ({
                    value: getOrder(row).data.recordAnswers.get(recordId)?.excelValues[index]?.value?.toString() ?? '',
                }),
            })),
        });
    };

    // Custom order fields (in the order they occur in the orders)
    for (const order of orders) {
        for (const answer of order.data.fieldAnswers) {
            const fieldId = answer.field.id;
            if (fieldIds.has(fieldId)) {
                continue;
            }
            fieldIds.add(fieldId);

            groups.push(singleColumnGroup<R>({
                id: `fieldAnswers.${fieldId}`,
                name: answer.field.name.toString(),
                category: columnCategories.questions,
                getValue: row => ({
                    value: getOrder(row).data.fieldAnswers.find(a => a.field.id === fieldId)?.answer ?? '',
                }),
            }));
        }
    }

    // Records configured on the webshop, grouped per record category (nested categories are flattened)
    const customerRecordCategoryId = webshop.meta.customerSettings.recordCategory?.id;
    for (const recordCategory of RecordCategory.flattenCategoriesWith(webshop.meta.allRecordCategories, isExportable)) {
        // Questions about the customer belong to the customer details: the name of their category is never shown
        const categoryName = recordCategory.id === customerRecordCategoryId ? columnCategories.customer : recordCategory.name.toString();
        for (const record of recordCategory.records) {
            if (recordIds.has(record.id)) {
                continue;
            }
            recordIds.add(record.id);
            addRecordGroup(record.id, record.name.toString(), categoryName, record.excelColumns);
        }
    }

    // Deleted records that still have answers in the exported orders
    for (const order of orders) {
        for (const answer of order.data.recordAnswers.values()) {
            if (recordIds.has(answer.settings.id) || !isExportable(answer.settings)) {
                continue;
            }
            recordIds.add(answer.settings.id);
            addRecordGroup(answer.settings.id, answer.settings.name.toString(), columnCategories.questions, answer.excelColumns);
        }
    }

    return groups;
}

/**
 * One column per cart item option: product price choice, ticket date, option menus and
 * open questions of products. Deduplicated by name, exactly like the answers are entered.
 */
function getCartItemOptionGroups(webshop: Webshop, orders: PrivateOrder[]): SelectableXlsxTransformerColumn<OrderLineRow>[] {
    const names = new Map<string, string>(); // slug -> first seen name

    const addName = (name: string) => {
        const slug = Formatter.slug(name);
        if (!names.has(slug)) {
            names.set(slug, name);
        }
    };

    const addProduct = (product: Product) => {
        if (product.prices.length > 1) {
            addName($t('%x8'));
        }

        if ((product.type === ProductType.Ticket || product.type === ProductType.Voucher) && product.dateRange) {
            addName($t('%x9'));
        }

        for (const menu of product.optionMenus) {
            addName(menu.name.toString());
        }

        for (const field of product.customFields) {
            addName(field.name.toString());
        }
    };

    for (const product of webshop.productsInOrder) {
        addProduct(product);
    }

    // Include options of deleted products that are still used in the exported orders
    for (const order of orders) {
        for (const item of order.data.cart.items) {
            addProduct(item.product);
        }
    }

    return [...names.entries()].map(([slug, name]) => singleColumnGroup<OrderLineRow>({
        id: `option.${slug}`,
        name,
        category: columnCategories.item,
        getValue: ({ item }) => ({ value: getCartItemOptionValue(item, slug) }),
    }));
}

function getCartItemOptionValue(item: CartItem, slug: string): string {
    let value = '';

    // Product price choice
    if (item.product.prices.length > 1 && Formatter.slug($t('%x8')) === slug) {
        value = item.productPrice.name.toString();
    }

    // Ticket date/time
    if ((item.product.type === ProductType.Ticket || item.product.type === ProductType.Voucher) && item.product.dateRange && Formatter.slug($t('%x9')) === slug) {
        value = item.product.dateRange.toString();
    }

    // Option menu's
    for (const option of item.options) {
        if (Formatter.slug(option.optionMenu.name) === slug) {
            value = value ? (value + ', ' + option.option.name) : option.option.name.toString();
        }
    }

    // Open questions
    for (const answer of item.fieldAnswers) {
        if (Formatter.slug(answer.field.name) === slug) {
            value = answer.answer;
        }
    }

    return value;
}

/**
 * Participant of a cart item (products with `enableCustomer`): customer details and the answers to the
 * product's own record category. Only present when a product in the webshop or in the orders collects them.
 */
function getCartItemCustomerGroups(webshop: Webshop, orders: PrivateOrder[]): SelectableXlsxTransformerColumn<OrderLineRow>[] {
    const products = [...webshop.productsInOrder, ...orders.flatMap(order => order.data.cart.items.map(item => item.product))];
    if (!products.some(product => product.enableCustomer) && !orders.some(order => order.data.cart.items.some(item => item.customer))) {
        return [];
    }

    const customerColumn = (id: string, name: string, getValue: (item: CartItem) => CellValue) => singleColumnGroup<OrderLineRow>({
        id: `itemCustomer.${id}`,
        name,
        category: columnCategories.participant,
        getValue: ({ item }) => item.customer ? getValue(item) : { value: '' },
    });

    const groups: SelectableXlsxTransformerColumn<OrderLineRow>[] = [
        customerColumn('firstName', $t('%1MT'), item => ({ value: item.customer!.firstName })),
        customerColumn('lastName', $t('%1MU'), item => ({ value: item.customer!.lastName })),
        customerColumn('email', $t('%1FK'), item => ({ value: item.customer!.email })),
        customerColumn('phone', $t('%2k'), item => ({ value: item.customer!.phone })),
        customerColumn('birthDay', $t('%17w'), item => item.customer!.birthDay ? { value: item.customer!.birthDay, style: { numberFormat: { formatCode: 'dd/mm/yyyy' } } } : { value: '' }),
        customerColumn('gender', $t('%Zd4'), item => ({ value: item.customer!.gender === Gender.Other ? '' : getGenderName(item.customer!.gender) })),
        customerColumn('address', $t('%Cn'), item => ({ value: item.customer!.address?.toString() ?? '' })),
    ];

    // Files and images cannot be represented in a spreadsheet cell
    const isExportable = (record: { type: RecordType; excelColumns: unknown[] }) => record.type !== RecordType.File && record.type !== RecordType.Image && record.excelColumns.length > 0;
    const recordIds = new Set<string>();

    const addRecordGroup = (recordId: string, recordName: string, excelColumns: { name: string; width?: number; defaultCategory?: string }[]) => {
        if (recordIds.has(recordId)) {
            return;
        }
        recordIds.add(recordId);
        groups.push({
            id: `itemRecordAnswers.${recordId}`,
            name: recordName,
            category: columnCategories.participant,
            columns: excelColumns.map((column, index) => ({
                id: `itemRecordAnswers.${recordId}.${index}`,
                name: column.defaultCategory ? (column.defaultCategory + ' - ' + column.name) : column.name,
                defaultCategory: recordName,
                width: 0,
                getValue: ({ item }: OrderLineRow) => ({
                    value: item.recordAnswers.get(recordId)?.excelValues[index]?.value?.toString() ?? '',
                }),
            })),
        });
    };

    for (const product of products) {
        for (const record of product.resolvedCustomerSettings.recordCategory?.getAllRecords() ?? []) {
            if (isExportable(record)) {
                addRecordGroup(record.id, record.name.toString(), record.excelColumns);
            }
        }
    }

    // Deleted records that still have answers in the exported orders
    for (const order of orders) {
        for (const item of order.data.cart.items) {
            for (const answer of item.recordAnswers.values()) {
                if (isExportable(answer.settings)) {
                    addRecordGroup(answer.settings.id, answer.settings.name.toString(), answer.excelColumns);
                }
            }
        }
    }

    return groups;
}

/**
 * One column per product combination (product + price + options) containing the ordered amount,
 * used in the 'orders' sheet.
 */
function getItemAmountGroups(webshop: Webshop, orders: PrivateOrder[]): SelectableXlsxTransformerColumn<PrivateOrder>[] {
    const names = new Map<string, string>(); // slug -> group name

    const addGroupingString = (group: string) => {
        const slug = Formatter.slug(group);
        if (!names.has(slug)) {
            names.set(slug, group);
        }
    };

    // First add all products that have maximum 1 option menu and product prices
    for (const product of webshop.productsInOrder) {
        if (product.optionMenus.length > 1) {
            continue;
        }

        if (product.optionMenus[0] && product.optionMenus[0].multipleChoice) {
            continue;
        }

        for (const productPrice of product.prices) {
            for (const option of product.optionMenus[0]?.options ?? [null]) {
                addGroupingString(cartItemGroupingString(CartItem.create({
                    product,
                    productPrice,
                    options: option
                        ? [CartItemOption.create({
                                option,
                                optionMenu: product.optionMenus[0],
                            })]
                        : [],
                })));
            }
        }
    }

    // Combinations in the exported orders (e.g. of deleted products)
    for (const order of orders) {
        for (const item of order.data.cart.items) {
            addGroupingString(cartItemGroupingString(item));
        }
    }

    return [...names.entries()].map(([slug, name]) => singleColumnGroup<PrivateOrder>({
        id: `item.${slug}`,
        name,
        category: columnCategories.orderedItems,
        width: name.length,
        getValue: (order) => {
            let amount = 0;
            for (const item of order.data.cart.items) {
                if (Formatter.slug(cartItemGroupingString(item)) === slug) {
                    amount += item.amount;
                }
            }
            return { value: amount };
        },
    }));
}

/**
 * Sheet with one row per ordered cart item.
 */
function getOrderLinesSheet(webshop: Webshop, orders: PrivateOrder[]): SelectableXlsxTransformerSheet<PrivateOrderWithTickets, OrderLineRow> {
    return {
        id: 'orderLines',
        name: $t('%xP'),
        description: $t('%ZfB'),
        transform: orders => orders.flatMap(order => order.data.cart.items.map(item => ({ order, item }))),
        expandableColumns: [
            ...getOrderDetailGroups<OrderLineRow>(row => row.order),
            ...getAnswerGroups<OrderLineRow>(webshop, orders, row => row.order),
            singleColumnGroup<OrderLineRow>({
                id: 'comments',
                name: $t('%Ve'),
                description: $t('%Zem'),
                category: columnCategories.order,
                getValue: row => ({ value: row.order.data.comments }),
            }),
            singleColumnGroup<OrderLineRow>({
                id: 'product',
                name: $t('%Sc'),
                category: columnCategories.item,
                getValue: row => ({ value: row.item.product.name.toString() }),
            }),
            singleColumnGroup<OrderLineRow>({
                id: 'amount',
                name: $t('%M4'),
                description: $t('%Zf1'),
                category: columnCategories.item,
                getValue: row => ({
                    value: row.item.amount,
                    style: integerStyle(),
                }),
            }),
            singleColumnGroup<OrderLineRow>({
                id: 'unitPrice',
                name: $t('%xC'),
                description: $t('%ZfX'),
                category: columnCategories.item,
                getValue: row => ({
                    value: (row.item.getUnitPrice(row.order.data.cart) ?? 0) / 10000,
                    style: currencyStyle(),
                }),
            }),
            singleColumnGroup<OrderLineRow>({
                id: 'extraPrice',
                name: $t('%xD'),
                description: $t('%Zez'),
                category: columnCategories.item,
                getValue: row => ({
                    value: (row.item.getPartialExtraPrice(row.order.data.cart) ?? 0) / 10000,
                    style: currencyStyle(),
                }),
            }),
            singleColumnGroup<OrderLineRow>({
                id: 'discount',
                name: $t('%176'),
                description: $t('%ZfT'),
                category: columnCategories.item,
                getValue: row => ({
                    value: (row.item.getPriceWithDiscounts() - row.item.getPriceWithoutDiscounts()) / 10000,
                    style: currencyStyle(),
                }),
            }),
            singleColumnGroup<OrderLineRow>({
                id: 'price',
                name: $t('%1IP'),
                description: $t('%ZfN'),
                category: columnCategories.item,
                getValue: row => ({
                    value: (row.item.getPriceWithDiscounts() ?? 0) / 10000,
                    style: currencyStyle(),
                }),
            }),
            ...getCartItemOptionGroups(webshop, orders),
            ...getCartItemCustomerGroups(webshop, orders),
            singleColumnGroup<OrderLineRow>({
                id: 'seats',
                name: $t('%sB'),
                category: columnCategories.item,
                getValue: row => ({
                    value: row.item.seats.slice().sort(ReservedSeat.sort).map(s => s.getNameString(webshop, row.item.product)).join(', '),
                }),
            }),
            ...(orders.some(order => order.data.cart.items.some(item => item.uitpasNumbers.length > 0))
                ? [singleColumnGroup<OrderLineRow>({
                        id: 'uitpasNumbers',
                        name: $t('%1B4'),
                        category: columnCategories.item,
                        getValue: row => ({
                            value: row.item.uitpasNumbers.map(u => DataValidator.formatUitpasNumber(u.uitpasNumber)).join(', '),
                        }),
                    })]
                : []),
            ...getCheckoutDetailGroups<OrderLineRow>(row => row.order),
            ...getOrderStatusGroups<OrderLineRow>(row => row.order),
        ],
    };
}

function getCheckoutDetailGroups<R>(getOrder: (row: R) => PrivateOrder): SelectableXlsxTransformerColumn<R>[] {
    return [
        singleColumnGroup<R>({
            id: 'checkoutMethod',
            name: $t('%xE'),
            category: columnCategories.checkout,
            getValue: row => ({ value: getCheckoutTypeString(getOrder(row)) }),
        }),
        singleColumnGroup<R>({
            id: 'checkoutAddress',
            name: $t('%xF'),
            description: $t('%Zeg'),
            category: columnCategories.checkout,
            getValue: row => ({ value: getCheckoutAddressString(getOrder(row)) }),
        }),
        singleColumnGroup<R>({
            id: 'timeSlotDate',
            name: $t('%7R'),
            description: $t('%ZfI'),
            category: columnCategories.checkout,
            getValue: (row) => {
                const timeSlot = getOrder(row).data.timeSlot;
                return { value: timeSlot ? Formatter.capitalizeFirstLetter(Formatter.dateWithDay(timeSlot.date)) : '/' };
            },
        }),
        singleColumnGroup<R>({
            id: 'timeSlotTime',
            name: $t('%1GD'),
            category: columnCategories.checkout,
            getValue: (row) => {
                const timeSlot = getOrder(row).data.timeSlot;
                return { value: timeSlot ? (Formatter.minutes(timeSlot.startTime) + ' - ' + Formatter.minutes(timeSlot.endTime)) : '/' };
            },
        }),
    ];
}

function getOrderStatusGroups<R>(getOrder: (row: R) => PrivateOrder): SelectableXlsxTransformerColumn<R>[] {
    return [
        singleColumnGroup<R>({
            id: 'paymentMethod',
            name: $t('%M7'),
            category: columnCategories.payment,
            getValue: row => ({ value: PaymentMethodHelper.getNameCapitalized(getOrder(row).data.paymentMethod) }),
        }),
        singleColumnGroup<R>({
            id: 'paid',
            name: $t('%1OD'),
            description: $t('%ZeX'),
            category: columnCategories.payment,
            getValue: row => ({ value: getOrder(row).openBalance <= 0 ? $t('%1OD') : $t('%xI') }),
        }),
        singleColumnGroup<R>({
            id: 'status',
            name: $t('%1A'),
            description: $t('%ZfE'),
            category: columnCategories.payment,
            getValue: row => ({ value: OrderStatusHelper.getName(getOrder(row).status) }),
        }),
        singleColumnGroup<R>({
            id: 'discountCodes',
            name: $t('%1MX'),
            description: $t('%Zf2'),
            category: columnCategories.payment,
            getValue: row => ({ value: getOrder(row).data.discountCodes.map(d => d.code).join(', ') }),
        }),
    ];
}

/**
 * Sheet with one row per order.
 */
function getOrdersSheet(webshop: Webshop, orders: PrivateOrder[]): SelectableXlsxTransformerSheet<PrivateOrderWithTickets, PrivateOrder> {
    return {
        id: 'orders',
        name: $t('%xQ'),
        description: $t('%Zf0'),
        transform: orders => orders,
        expandableColumns: [
            ...getOrderDetailGroups<PrivateOrder>(order => order),
            ...getAnswerGroups<PrivateOrder>(webshop, orders, order => order),
            singleColumnGroup<PrivateOrder>({
                id: 'comments',
                name: $t('%Ve'),
                description: $t('%Zem'),
                category: columnCategories.order,
                getValue: order => ({ value: order.data.comments }),
            }),
            ...getCheckoutDetailGroups<PrivateOrder>(order => order),
            singleColumnGroup<PrivateOrder>({
                id: 'subtotal',
                name: $t('%xJ'),
                description: $t('%Zey'),
                category: columnCategories.price,
                getValue: order => ({
                    value: order.data.cart.priceWithDiscounts / 10000,
                    style: currencyStyle(),
                }),
            }),
            singleColumnGroup<PrivateOrder>({
                id: 'discount',
                name: $t('%176'),
                description: $t('%Zf5'),
                category: columnCategories.price,
                getValue: order => ({
                    value: (order.data.appliedPercentageDiscount + order.data.fixedDiscount) / 10000,
                    style: currencyStyle(),
                }),
            }),
            singleColumnGroup<PrivateOrder>({
                id: 'deliveryPrice',
                name: $t('%Sn'),
                category: columnCategories.price,
                getValue: order => ({
                    value: order.data.deliveryPrice / 10000,
                    style: currencyStyle(),
                }),
            }),
            singleColumnGroup<PrivateOrder>({
                id: 'administrationFee',
                name: $t('%xK'),
                category: columnCategories.price,
                getValue: order => ({
                    value: order.data.administrationFee / 10000,
                    style: currencyStyle(),
                }),
            }),
            singleColumnGroup<PrivateOrder>({
                id: 'totalPrice',
                name: $t('%xL'),
                description: $t('%ZfC'),
                category: columnCategories.price,
                getValue: order => ({
                    value: order.data.totalPrice / 10000,
                    style: currencyStyle(),
                }),
            }),
            ...getOrderStatusGroups<PrivateOrder>(order => order),
            ...getItemAmountGroups(webshop, orders),
        ],
    };
}

type TicketRow = {
    order: PrivateOrderWithTickets;
    ticket: TicketPublicPrivate;
};

/**
 * Sheet with one row per ticket.
 */
function getTicketsSheet(webshop: Webshop, organization: Organization): SelectableXlsxTransformerSheet<PrivateOrderWithTickets, TicketRow> {
    return {
        id: 'tickets',
        name: $t('%1AU'),
        description: $t('%Zeu'),
        warning: $t('%Zfa'),
        transform: orders => orders.flatMap(order =>
            order.tickets
                .filter(ticket => !ticket.deletedAt)
                .map(ticket => ticket.getPublic(order))
                .sort(TicketPublic.sort)
                .map(ticket => ({ order, ticket })),
        ),
        expandableColumns: [
            singleColumnGroup<TicketRow>({
                id: 'number',
                name: $t('%xA'),
                category: columnCategories.order,
                getValue: row => ({
                    value: row.order.number ?? 0,
                    style: integerStyle(),
                }),
            }),
            singleColumnGroup<TicketRow>({
                id: 'product',
                name: $t('%Sc'),
                category: columnCategories.ticket,
                getValue: row => ({ value: row.ticket.getTitle() }),
            }),
            singleColumnGroup<TicketRow>({
                id: 'description',
                name: $t('%6o'),
                description: $t('%Zf6'),
                category: columnCategories.ticket,
                getValue: (row) => {
                    if (row.ticket.isSingle) {
                        return { value: row.ticket.items[0].descriptionWithoutDate.replaceAll('\n', ' - ') };
                    }
                    // A ticket for a whole order: list the ordered items
                    return { value: row.ticket.items.map(item => item.amount + 'x ' + item.product.name).join(', ') };
                },
            }),
            singleColumnGroup<TicketRow>({
                id: 'indexText',
                name: $t('%cH'),
                description: $t('%Zes'),
                category: columnCategories.ticket,
                getValue: row => ({ value: row.ticket.getIndexText() ?? '' }),
            }),
            singleColumnGroup<TicketRow>({
                id: 'seat',
                name: $t('%sA'),
                category: columnCategories.ticket,
                getValue: (row) => {
                    const product = row.ticket.items[0]?.product;
                    return { value: row.ticket.seat && product ? row.ticket.seat.getNameString(webshop, product) : '' };
                },
            }),
            singleColumnGroup<TicketRow>({
                id: 'ticketDate',
                name: $t('%x9'),
                category: columnCategories.ticket,
                getValue: (row) => {
                    const dateRange = row.ticket.isSingle ? row.ticket.items[0].product.dateRange : null;
                    return { value: dateRange ? dateRange.toString() : '' };
                },
            }),
            singleColumnGroup<TicketRow>({
                id: 'price',
                name: $t('%1IP'),
                category: columnCategories.ticket,
                getValue: row => ({
                    value: row.ticket.getPrice(row.order) / 10000,
                    style: currencyStyle(),
                }),
            }),
            singleColumnGroup<TicketRow>({
                id: 'customer.firstName',
                name: $t('%1MT'),
                category: columnCategories.customer,
                getValue: row => ({ value: row.order.data.customer.firstName }),
            }),
            singleColumnGroup<TicketRow>({
                id: 'customer.lastName',
                name: $t('%1MU'),
                category: columnCategories.customer,
                getValue: row => ({ value: row.order.data.customer.lastName }),
            }),
            singleColumnGroup<TicketRow>({
                id: 'customer.email',
                name: $t('%xB'),
                category: columnCategories.customer,
                getValue: row => ({ value: row.order.data.customer.email }),
            }),
            singleColumnGroup<TicketRow>({
                id: 'scannedAt',
                name: $t('%ZeW'),
                description: $t('%ZfS'),
                category: columnCategories.scanning,
                getValue: (row) => {
                    if (!row.ticket.scannedAt) {
                        return { value: '' };
                    }
                    return {
                        value: row.ticket.scannedAt,
                        style: {
                            numberFormat: {
                                formatCode: 'dd/mm/yyyy hh:mm',
                            },
                        },
                    };
                },
            }),
            singleColumnGroup<TicketRow>({
                id: 'scannedBy',
                name: $t('%Vx'),
                category: columnCategories.scanning,
                getValue: row => ({ value: row.ticket.scannedBy ?? '' }),
            }),
            singleColumnGroup<TicketRow>({
                id: 'secret',
                name: $t('%Zf4'),
                description: $t('%Zep'),
                category: columnCategories.qrCode,
                getValue: row => ({ value: row.ticket.secret }),
            }),
            singleColumnGroup<TicketRow>({
                id: 'url',
                name: $t('%Zel'),
                description: $t('%ZfG'),
                category: columnCategories.qrCode,
                getValue: row => ({ value: 'https://' + webshop.getUrl(organization) + '/tickets/' + row.ticket.secret }),
            }),
        ],
    };
}

type ProductTotalRow = {
    amount: number;
    name: string;
    variant: string;
    grouping: string;
};

function getProductTotalRows(orders: PrivateOrder[]): ProductTotalRow[] {
    const counter: Map<string, ProductTotalRow> = new Map();

    for (const order of orders) {
        for (const item of order.data.cart.items) {
            const code = item.codeWithoutFields;
            let existing = counter.get(code);
            if (!existing) {
                existing = { amount: 0, name: item.product.name.toString(), variant: item.descriptionWithoutFields, grouping: cartItemGroupingString(item) };
                counter.set(code, existing);
            }
            existing.amount += item.amount;
        }
    }

    const arr = Array.from(counter.values());
    arr.sort((a, b) => Sorter.stack(Sorter.byStringProperty(a, b, 'name'), Sorter.byNumberProperty(a, b, 'amount')));
    return arr;
}

/**
 * Sheet with the total ordered amount per product combination.
 * Only included if there is at least one combination that differs from the product name itself.
 */
function getProductsSheet(): SelectableXlsxTransformerSheet<PrivateOrderWithTickets, ProductTotalRow> {
    return {
        id: 'products',
        name: $t('%15p'),
        description: $t('%ZfK'),
        transform: orders => getProductTotalRows(orders),
        expandableColumns: [
            singleColumnGroup<ProductTotalRow>({
                id: 'product',
                name: $t('%Sc'),
                getValue: row => ({ value: row.name }),
            }),
            singleColumnGroup<ProductTotalRow>({
                id: 'variant',
                name: $t('%1y'),
                getValue: row => ({ value: row.variant }),
            }),
            singleColumnGroup<ProductTotalRow>({
                id: 'amount',
                name: $t('%M4'),
                getValue: row => ({
                    value: row.amount,
                    style: integerStyle(),
                }),
            }),
        ],
    };
}

type OptionTotalRow = {
    amount: number;
    name: string;
    date: string;
    optionCounts: Map<string, number>;
    productPriceCounts: Map<string, number>;
};

function getProductDateString(product: Product): string {
    if ((product.type === ProductType.Ticket || product.type === ProductType.Voucher) && product.dateRange) {
        return Formatter.capitalizeFirstLetter(product.dateRange.toString());
    }
    return '';
}

function getOptionTotalRows(webshop: Webshop, orders: PrivateOrder[]): OptionTotalRow[] {
    const counter: Map<string, OptionTotalRow> = new Map();

    // First insert the products in order, so all products are visible, even without orders
    for (const product of webshop.productsInOrder) {
        const date = getProductDateString(product);
        const code = Formatter.slug(product.name + date);
        if (!counter.has(code)) {
            counter.set(code, { amount: 0, name: product.name.toString(), date, optionCounts: new Map(), productPriceCounts: new Map() });
        }
    }

    for (const order of orders) {
        for (const item of order.data.cart.items) {
            const date = getProductDateString(item.product);
            const code = Formatter.slug(item.product.name + date);

            let productData = counter.get(code);
            if (!productData) {
                productData = { amount: 0, name: item.product.name.toString(), date, optionCounts: new Map(), productPriceCounts: new Map() };
                counter.set(code, productData);
            }

            productData.amount += item.amount;

            if (item.productPrice.name.length > 0) {
                const name = Formatter.slug(item.productPrice.name);
                productData.productPriceCounts.set(name, (productData.productPriceCounts.get(name) ?? 0) + item.amount);
            }

            for (const option of item.options) {
                const name = Formatter.slug(option.option.name);
                productData.optionCounts.set(name, (productData.optionCounts.get(name) ?? 0) + item.amount);
            }
        }
    }

    return Array.from(counter.values());
}

/**
 * Sheet with the total ordered amount per product, with a column per price choice and option.
 */
function getOptionsSheet(webshop: Webshop, orders: PrivateOrder[]): SelectableXlsxTransformerSheet<PrivateOrderWithTickets, OptionTotalRow> {
    const productPriceNames = new Map<string, string>(); // slug -> name
    const optionNames = new Map<string, string>(); // slug -> name

    for (const product of webshop.productsInOrder) {
        for (const price of product.prices) {
            const name = price.name.fallback($t('%132'));
            const slug = Formatter.slug(name);
            if (!productPriceNames.has(slug)) {
                productPriceNames.set(slug, name);
            }
        }

        for (const optionMenu of product.optionMenus) {
            for (const option of optionMenu.options) {
                const slug = Formatter.slug(option.name);
                if (!optionNames.has(slug)) {
                    optionNames.set(slug, option.name.toString());
                }
            }
        }
    }

    // Add missing price choices and options of deleted products
    for (const order of orders) {
        for (const item of order.data.cart.items) {
            if (item.productPrice.name.length > 0) {
                const name = item.productPrice.name.toString();
                const slug = Formatter.slug(name);
                if (!productPriceNames.has(slug)) {
                    productPriceNames.set(slug, name);
                }
            }

            for (const option of item.options) {
                const slug = Formatter.slug(option.option.name);
                if (!optionNames.has(slug)) {
                    optionNames.set(slug, option.option.name.toString());
                }
            }
        }
    }

    return {
        id: 'options',
        name: $t('%xR'),
        description: $t('%Zen'),
        transform: orders => getOptionTotalRows(webshop, orders),
        expandableColumns: [
            singleColumnGroup<OptionTotalRow>({
                id: 'product',
                name: $t('%Sc'),
                category: columnCategories.item,
                getValue: row => ({ value: row.name }),
            }),
            singleColumnGroup<OptionTotalRow>({
                id: 'date',
                name: $t('%7R'),
                category: columnCategories.item,
                getValue: row => ({ value: row.date }),
            }),
            singleColumnGroup<OptionTotalRow>({
                id: 'total',
                name: $t('%xL'),
                description: $t('%ZfF'),
                category: columnCategories.item,
                getValue: row => ({
                    value: row.amount,
                    style: integerStyle(),
                }),
            }),
            ...[...productPriceNames.entries()].map(([slug, name]) => singleColumnGroup<OptionTotalRow>({
                id: `price.${slug}`,
                name,
                description: $t('%ZfA'),
                category: columnCategories.priceChoices,
                getValue: row => ({
                    value: row.productPriceCounts.get(slug) ?? 0,
                    style: integerStyle(),
                }),
            })),
            ...[...optionNames.entries()].map(([slug, name]) => singleColumnGroup<OptionTotalRow>({
                id: `option.${slug}`,
                name,
                description: $t('%ZfO'),
                category: columnCategories.options,
                getValue: row => ({
                    value: row.optionCounts.get(slug) ?? 0,
                    style: integerStyle(),
                }),
            })),
        ],
    };
}

/**
 * All the sheets (with selectable column groups) available in the Excel export of webshop orders.
 */
export function getOrdersSelectableXlsxTransformerSheets(webshop: Webshop, orders: PrivateOrderWithTickets[], organization: Organization): SelectableXlsxTransformerSheet<PrivateOrderWithTickets, any>[] {
    const sheets: SelectableXlsxTransformerSheet<PrivateOrderWithTickets, any>[] = [
        getOrderLinesSheet(webshop, orders),
        getOrdersSheet(webshop, orders),
    ];

    // Only include the tickets sheet for webshops with tickets
    if (webshop.hasTickets || orders.some(order => order.tickets.length > 0)) {
        sheets.push(getTicketsSheet(webshop, organization));
    }

    // Only include the product totals sheet if there is a combination that differs from the product name
    const hasVariant = getProductTotalRows(orders).some(row => row.grouping !== row.name);
    if (hasVariant) {
        sheets.push(getProductsSheet());
    }

    sheets.push(getOptionsSheet(webshop, orders));

    return sheets.map(sheet => ({
        ...sheet,
        groups: groupColumnsByCategory(sheet.expandableColumns),
    }));
}
