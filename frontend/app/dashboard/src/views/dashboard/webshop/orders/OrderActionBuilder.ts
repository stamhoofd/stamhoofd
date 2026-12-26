import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType, Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray } from '@stamhoofd/common-encoding';
import type { usePresent } from '@stamhoofd/browser-navigation';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { AsyncComponent, LoadComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import type { RecipientChooseOneOption } from '@stamhoofd/components/email/EmailView.vue';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { manualFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { isMailchimpReady } from '@stamhoofd/components/mailchimp/useMailchimp.ts';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { TableAction, TableActionSelection } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { AsyncTableAction, InMemoryTableAction, MenuTableAction } from '@stamhoofd/components/tables/classes/TableAction.ts';
import type { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import type { ExcelWorkbookFilter, Platform, PrivateOrderWithTickets, PrivatePayment } from '@stamhoofd/structures';
import { BalanceItemRelationType, EmailRecipientSubfilter, LimitedFilteredRequest, OrderStatus, OrderStatusHelper, Payment, PaymentGeneral, PaymentMethod, PaymentStatus, PrivateOrder, TicketPrivate } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { MailchimpSyncRequest, MailchimpSyncType } from '@stamhoofd/structures/mailchimp/MailchimpSyncRequest.js';
import { CustomerFieldRequirement } from '@stamhoofd/structures/webshops/CustomerFieldRequirement.js';
import { Formatter } from '@stamhoofd/utility';
import type { WebshopManager } from '../WebshopManager';
import { StalePaymentError } from '../repositories/WebshopOrdersRepo';
import { OrderRequiredFilterHelper } from './OrderRequiredFilterHelper';
import { useOrderPopupAccess } from './useOrderAccess';

export class OrderActionBuilder {
    webshopManager: WebshopManager;
    organizationManager: OrganizationManager;
    platform: Platform;

    present: ReturnType<typeof usePresent>;

    constructor(settings: {
        present: ReturnType<typeof usePresent>;
        webshopManager: WebshopManager;
        organizationManager: OrganizationManager;
        platform: Platform;
    }) {
        this.present = settings.present;
        this.webshopManager = settings.webshopManager;
        this.organizationManager = settings.organizationManager;
        this.platform = settings.platform;
    }

    getOrderSelection<T extends PrivateOrder>(current: T): TableActionSelection<T> {
        const manager = this.webshopManager;
        const signal = manager.syncSignal;
        const assertActionAccess = () => manager.assertCachedOrderAccess(signal);
        return {
            filter: new LimitedFilteredRequest({ filter: { id: current.id }, limit: 2 }),
            fetcher: {
                assertActionAccess,
                async fetch() {
                    await assertActionAccess();
                    return { results: [current] };
                },
                async fetchCount() {
                    await assertActionAccess();
                    return 1;
                },
            },
            markedRows: new Map([[current.id, current]]),
            markedRowsAreSelected: true,
        };
    }

    getStatusActions(): TableAction<PrivateOrder>[] {
        return Object.values(OrderStatus).filter(s => s !== OrderStatus.Deleted).map((status) => {
            return new InMemoryTableAction({
                name: OrderStatusHelper.getName(status),
                requireUnchangedSelection: true,
                needsSelection: true,
                allowAutoSelectAll: false,
                destructive: status === OrderStatus.Canceled,
                handler: async (orders: PrivateOrder[], _fetched, stillSelected) => {
                    await this.markAs(orders, status, stillSelected);
                },
            });
        });
    }

    getTicketStatusActions(): TableAction<PrivateOrderWithTickets>[] {
        return [true, false].map(scan => new InMemoryTableAction<PrivateOrderWithTickets>({
            name: scan ? $t('%V1') : $t('%1MZ'),
            requireUnchangedSelection: true,
            needsSelection: true,
            allowAutoSelectAll: false,
            handler: async (orders: PrivateOrderWithTickets[]) => {
                const patches: AutoEncoderPatchType<TicketPrivate>[] = [];
                const expected = new Map<string, Date | null>();
                for (const order of orders) {
                    for (const ticket of order.tickets) {
                        if ((ticket.scannedAt !== null) === scan) {
                            continue;
                        }
                        expected.set(ticket.secret, ticket.scannedAt);
                        patches.push(TicketPrivate.patch({
                            id: ticket.id,
                            secret: ticket.secret,
                            scannedAt: scan ? new Date() : null,
                            scannedBy: scan ? this.organizationManager.$context.user?.firstName ?? null : null,
                        }));
                    }
                }
                await this.webshopManager.tickets.putPatches(patches, expected);
            },
        }));
    }

    getPaymentActions(): TableAction<PrivateOrder>[] {
        return [true, false].map(paid => new InMemoryTableAction<PrivateOrder>({
            name: paid ? $t('%1OD') : $t('%18v'),
            requireUnchangedSelection: true,
            allowAutoSelectAll: false,
            handler: (orders, _fetched, stillSelected) => this.markPaid(orders, paid, stillSelected),
        }));
    }

    /** For the menu of a single order, where the notes are only visible once there are any. */
    getCommentsAction(order: PrivateOrder): TableAction<PrivateOrderWithTickets> {
        return new InMemoryTableAction({
            name: order.data.comments ? $t('%ZoU') : $t('Notities toevoegen'),
            enabled: () => this.webshopManager.hasWrite,
            icon: 'edit',
            priority: 1,
            groupIndex: 2,
            needsSelection: true,
            singleSelection: true,
            handler: async (orders: PrivateOrder[]) => {
                await this.editOrder(orders[0], 'comments');
            },
        });
    }

    getActions(options?: {
        includeAdd?: boolean;
        /** The view with this menu already has an edit button */
        excludeEditButton?: boolean;
    }): TableAction<PrivateOrderWithTickets>[] {
        return [
            new InMemoryTableAction({
                name: $t('%V2'),
                icon: 'add',
                priority: 1,
                groupIndex: 2,
                needsSelection: false,
                enabled: () => this.webshopManager.hasWrite && (options?.includeAdd ?? false),
                handler: async () => {
                    await this.createOrder();
                },
            }),

            new InMemoryTableAction({
                name: $t('%V3'),
                enabled: () => this.webshopManager.hasWrite && !options?.excludeEditButton,
                icon: 'edit',
                priority: 1,
                groupIndex: 2,
                needsSelection: true,
                singleSelection: true,
                handler: async (orders: PrivateOrder[]) => {
                    await this.editOrder(orders[0]);
                },
            }),

            new MenuTableAction({
                name: $t('%vW'),
                enabled: () => this.webshopManager.hasWrite,
                icon: 'flag',
                priority: 1,
                groupIndex: 2,
                needsSelection: true,
                allowAutoSelectAll: false,
                childActions: this.getStatusActions(),
            }),

            new MenuTableAction({
                name: $t('%V4'),
                enabled: () => this.webshopManager.hasWrite && this.webshopManager.preview.hasTickets,
                icon: 'flag',
                priority: 1,
                groupIndex: 2,
                needsSelection: true,
                allowAutoSelectAll: false,
                childActions: this.getTicketStatusActions(),
            }),

            new MenuTableAction({
                name: $t('%V5'),
                enabled: () => this.webshopManager.hasWrite,
                icon: 'card',
                priority: 0,
                groupIndex: 2,
                needsSelection: true,
                allowAutoSelectAll: false,
                childActions: this.getPaymentActions(),
            }),

            new InMemoryTableAction({
                name: $t('%V6'),
                icon: 'copy',
                priority: 0,
                groupIndex: 2,
                needsSelection: true,
                allowAutoSelectAll: false,
                singleSelection: true,
                handler: async (orders: PrivateOrder[]) => {
                    const order = orders[0];
                    // copy the link to clipboard
                    await navigator.clipboard.writeText('https://' + this.webshopManager.preview.getUrl(this.organizationManager.organization) + '/order/' + order!.id);
                    new Toast($t('%V7'), 'success').show();
                },
            }),

            new AsyncTableAction({
                name: $t('%Gb'),
                enabled: () => this.webshopManager.hasRead,
                icon: 'send',
                priority: 10,
                groupIndex: 3,
                handler: async (selection: TableActionSelection<PrivateOrder>) => {
                    await this.openMail(selection);
                },
            }),

            ...(this.webshopManager.preview.meta.customerSettings.phone !== CustomerFieldRequirement.Disabled
                ? [new InMemoryTableAction({
                        name: $t('%PI'),
                        enabled: () => this.webshopManager.hasRead,
                        icon: 'feedback-line',
                        priority: 9,
                        groupIndex: 3,

                        handler: async (orders: PrivateOrder[]) => {
                            await this.sms(orders);
                        },
                    })]
                : []),

            new InMemoryTableAction({
                name: $t('%V8'),
                requireUnchangedSelection: true,
                enabled: () => this.webshopManager.hasRead,
                icon: 'download',
                priority: 8,
                groupIndex: 3,
                handler: async (orders: PrivateOrderWithTickets[]) => {
                    await this.exportToExcel(orders);
                },
            }),

            ...(isMailchimpReady(this.organizationManager.$context, this.platform, this.organizationManager.organization)
                ? [new AsyncTableAction({
                        name: $t('%Zv8'),
                        icon: 'sync',
                        priority: 7,
                        groupIndex: 3,
                        handler: async (selection: TableActionSelection<PrivateOrder>) => {
                            await this.syncWithMailchimp(selection);
                        },
                    })]
                : []),

            new InMemoryTableAction({
                name: $t('%CJ'),
                icon: 'trash',
                destructive: true,
                enabled: () => this.webshopManager.hasWrite,
                priority: 0,
                groupIndex: 5,
                needsSelection: true,
                allowAutoSelectAll: false,
                requireUnchangedSelection: true,
                handler: async (orders: PrivateOrder[], _fetched, stillSelected) => {
                    await this.deleteOrders(orders, stillSelected);
                },
            }),
        ];
    }

    async syncWithMailchimp(selection: TableActionSelection<PrivateOrder>) {
        await this.present({
            components: [
                new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('@stamhoofd/components/mailchimp/MailchimpSyncView.vue'), {
                        request: MailchimpSyncRequest.create({
                            type: MailchimpSyncType.Orders,
                            webshopId: this.webshopManager.preview.id,
                            filter: selection.filter.filter,
                            search: selection.filter.search,
                        }),
                    }),
                }),
            ],
            modalDisplayStyle: 'popup',
        });
    }

    async createOrder() {
        const displayedComponent = await LoadComponent(() => import(/* webpackChunkName: "EditOrderView" */ './EditOrderView.vue'), {
            webshopManager: this.webshopManager,
            isNew: true,
        });
        this.present(displayedComponent.setDisplayStyle('popup')).catch(reportCaughtException('browser.navigation.present'));
    }

    async editOrder(order: PrivateOrder, mode?: 'comments') {
        const displayedComponent = await LoadComponent(() => import(/* webpackChunkName: "EditOrderView" */ './EditOrderView.vue'), {
            initialOrder: order,
            orderSignal: this.webshopManager.syncSignal,
            webshopManager: this.webshopManager,
            mode,
        });
        this.present(displayedComponent.setDisplayStyle('popup')).catch(reportCaughtException('browser.navigation.present'));
    }

    async sms(orders: PrivateOrder[]) {
        const displayedComponent = await LoadComponent(() => import(/* webpackChunkName: "SMSView" */ '@stamhoofd/components/views/SMSView.vue'), {
            customers: orders.map(o => o.data.customer),
            useCustomerAccess: useOrderPopupAccess.bind(null, this.webshopManager, this.webshopManager.syncSignal),
        });
        this.present(displayedComponent.setDisplayStyle('popup')).catch(reportCaughtException('browser.navigation.present'));
    }

    async openMail(selection: TableActionSelection<PrivateOrder>) {
        const filter = selection.filter.filter;
        const search = selection.filter.search;

        const options: RecipientChooseOneOption[] = [];

        let name = $t('%V9');

        if (selection.markedRows.size > 0) {
            name = $t('%VA');
        } else if (!OrderRequiredFilterHelper.isDefault(this.webshopManager.preview.id, selection.filter.filter)) {
            name = $t('%VB');
        }

        options.push({
            type: 'ChooseOne',
            options: [
                {
                    id: 'all',
                    name,
                    value: [
                        EmailRecipientSubfilter.create({
                            type: EmailRecipientFilterType.Orders,
                            filter,
                            search,
                        }),
                    ] },
            ],
        });

        const displayedComponent = new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('@stamhoofd/components/email/EmailView.vue'), {
                recipientFilterOptions: options,
                defaultSenderId: this.webshopManager.preview?.privateMeta.defaultEmailId,
                // The language of each order is known, so the email can be translated
                supportsTranslations: true,
                defaultLanguage: this.webshopManager.preview.meta.defaultLanguage,
            }),
        });
        await this.present({
            components: [
                displayedComponent,
            ],
            modalDisplayStyle: 'popup',
        });
    }

    async exportToExcel(orders: PrivateOrderWithTickets[]) {
        const signal = this.webshopManager.syncSignal;
        const assertAccess = () => this.webshopManager.assertCachedOrderAccess(signal);
        const webshop = this.webshopManager.webshop;
        const organization = this.organizationManager.organization;
        if (!webshop) {
            new Toast($t('%17l'), 'error red').show();
            return;
        }

        const hasCanceledOrders = !!orders.find(o => o.status === OrderStatus.Canceled);
        const hasNotCanceled = !!orders.find(o => o.status !== OrderStatus.Canceled);
        if (hasCanceledOrders && hasNotCanceled) {
            const confirmText = $t('%VD');
            const excludeCanceled = await CenteredMessage.confirm({
                title: $t('%VC'),
                confirmText,
                description: $t('%VE'),
                cancelText: $t('%VF'),
                destructive: true,
                availabilityDelay: confirmText !== $t('%4X') ? 1_000 : undefined,
            });
            if (excludeCanceled) {
                orders = orders.filter(o => o.status !== OrderStatus.Canceled);
            }
        }

        const { getSelectableWorkbook } = await import('./excel/getSelectableWorkbook');
        await assertAccess();

        await this.present({
            components: [
                new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('@stamhoofd/components/export/ExcelExportView.vue'), {
                        workbook: getSelectableWorkbook(webshop, orders, organization),
                        configurationId: 'webshop-orders-' + webshop.id,
                        localExporter: async (workbookFilter: ExcelWorkbookFilter) => {
                            const { exportOrdersToExcel } = await import('./excel/exportOrdersToExcel');
                            await assertAccess();
                            await exportOrdersToExcel({ webshop, orders, organization, filter: workbookFilter, assertAccess });
                        },
                    }),
                }),
            ],
            modalDisplayStyle: 'popup',
        });
    }

    async confirmCancel(orders: PrivateOrder[]) {
        const description = [
            this.webshopManager.preview.hasTickets
                ? $t('De voorraad komt opnieuw vrij en de tickets worden ongeldig.')
                : $t('De voorraad komt opnieuw vrij.'),
        ];

        if (orders.some(o => o.openBalance > 0)) {
            description.push($t('Het openstaande bedrag vervalt.'));
        }

        if (orders.some(o => o.pricePaid > 0)) {
            description.push($t('Reeds betaalde bedragen worden niet automatisch terugbetaald: dat moet je zelf doen.'));
        }

        description.push($t('Hiervan wordt geen e-mail verstuurd: je moet dit zelf communiceren.'));

        let title = $t('{count} bestellingen annuleren?', { count: orders.length });
        if (orders.length === 1) {
            const number = orders[0].number?.toString();
            const customer = orders[0].data.customer.name.trim();

            if (!number) {
                title = $t('Deze bestelling annuleren?');
            } else if (!customer) {
                title = $t('Bestelling {number} annuleren?', { number });
            } else {
                title = $t('Bestelling {number} ({customer}) annuleren?', { number, customer });
            }
        }

        return await CenteredMessage.confirm({
            title,
            description: description.join('\n\n'),
            confirmText: $t('%1Jy'),
            cancelText: $t('Niet annuleren'),
            destructive: true,
        });
    }

    async markAs(orders: PrivateOrder[], status: OrderStatus, stillSelected?: () => Promise<boolean>) {
        const signal = this.webshopManager.syncSignal;
        let didConfirmCancel = false;
        if (status === OrderStatus.Canceled) {
            const ordersToCancel = orders.filter(o => o.shouldIncludeStock);
            if (ordersToCancel.length > 0) {
                if (!await this.confirmCancel(ordersToCancel)) {
                    return;
                }
                if (!await this.canContinueAfterConfirmation(signal, stillSelected)) {
                    return;
                }
                didConfirmCancel = true;
            }
        }

        try {
            const wasCanceledOrDeleted = !!orders.find(o => o.status === OrderStatus.Canceled || o.status === OrderStatus.Deleted);
            const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
            for (const order of orders) {
                patches.addPatch(PrivateOrder.patch({ status, id: order.id }));
            }

            const originals = new Map(orders.map(order => [order.id, { order, status: order.status }]));
            let refreshFailed = false;
            const updatedOrders = await this.webshopManager.orders.putPatches(patches, (confirmed) => {
                refreshFailed = true;
                for (const result of confirmed) {
                    const original = originals.get(result.id);
                    // Keep concurrent updates and unverified payment data out of the status change.
                    if (original && original.order.status === original.status && original.order.updatedAt <= result.updatedAt) {
                        original.order.status = result.status;
                    }
                }
            });

            // Move all data to original orders
            for (const order of updatedOrders) {
                originals.get(order.id)?.order.set(order);
            }

            if (signal.aborted) {
                return;
            }

            if (refreshFailed) {
                new Toast($t('De status is opgeslagen. Vernieuw de bestellingen om de wijzigingen op dit toestel te zien.'), 'warning yellow').setHide(10000).show();
            } else if (status === OrderStatus.Deleted) {
                new Toast(orders.length == 1 ? $t('%VG') : $t('%VH'), 'success').setHide(1500).show();
            } else {
                new Toast($t('%VI'), 'success').setHide(1500).show();
            }

            if (status === OrderStatus.Canceled && !didConfirmCancel) {
                new Toast($t('%VJ'), 'warning yellow').setHide(10 * 1000).show();
            }
            if (wasCanceledOrDeleted !== (status === OrderStatus.Canceled || status === OrderStatus.Deleted)) {
                this.webshopManager.backgroundReloadWebshop();
            }
        } catch (e) {
            if (!signal.aborted) {
                Toast.fromError(e).show();
            }
        }
    }

    private async canContinueAfterConfirmation(signal: AbortSignal, stillSelected?: () => Promise<boolean>) {
        try {
            await this.webshopManager.assertCachedOrderAccess(signal);
        } catch (error) {
            if (!signal.aborted) {
                Toast.fromError(error).show();
            }
            return false;
        }
        if (signal.aborted) {
            return false;
        }
        // Only after the access check: this reads the local database, which must stay closed after closing the webshop.
        try {
            return (!stillSelected || await stillSelected()) && !signal.aborted;
        } catch (error) {
            if (signal.aborted) {
                return false;
            }
            throw error;
        }
    }

    async markPaid(orders: PrivateOrder[], paid = true, stillSelected?: () => Promise<boolean>) {
        const signal = this.webshopManager.syncSignal;
        const session = this.organizationManager.$context;
        const listEnabled = manualFeatureFlag('table-list-view', session, this.platform);
        if (listEnabled) {
            try {
                await this.webshopManager.orders.refreshUnsavedPayments(orders, signal);
            } catch (error) {
                if (signal.aborted) {
                    return;
                }
                throw error;
            }
            if (signal.aborted) {
                return;
            }
        }
        const data: PatchableArrayAutoEncoder<Payment> = new PatchableArray();
        let willSendEmail = false;

        for (const order of orders) {
            for (const payment of order.payments) {
                if (!payment.canChangeStatus) {
                    continue;
                }
                if (paid) {
                    if (payment.status !== PaymentStatus.Succeeded) {
                        data.addPatch(Payment.patch({
                            id: payment.id,
                            status: PaymentStatus.Succeeded,
                        }));

                        if (payment.method === PaymentMethod.Transfer && order.data.shouldSendPaymentUpdates) {
                            willSendEmail = true;
                        }
                    }
                } else {
                    if (payment.status === PaymentStatus.Succeeded) {
                        data.addPatch(Payment.patch({
                            id: payment.id,
                            status: PaymentStatus.Created,
                        }));
                    }
                }
            }
        }

        if (data.changes.length) {
            if (willSendEmail) {
                if (!await CenteredMessage.confirm({
                    title: $t('%MY'),
                    confirmText: paid ? $t('%1JQ') : $t('%MZ'),
                    description: paid ? $t('%VK') : undefined,
                })) {
                    return;
                }
                if (!await this.canContinueAfterConfirmation(signal, stillSelected)) {
                    return;
                }
            }
            if (signal.aborted) {
                return;
            }
            try {
                const snapshot = listEnabled
                    ? await this.webshopManager.orders.paymentSnapshot(orders, data.getPatches().map(patch => patch.id), signal)
                    : null;
                signal.throwIfAborted();
                const { response, latest, unresolved } = await this.webshopManager.database.withWriteConnection(async (connection) => {
                    const write = { signal, connection };
                    const response = await session.authenticatedServer.request({
                        method: 'PATCH',
                        path: '/organization/payments',
                        body: data,
                        // TODO: need to confirm response type
                        decoder: new ArrayDecoder(PaymentGeneral as Decoder<PaymentGeneral>),
                        shouldRetry: false,
                    });

                    const latest = new Map<string, PrivatePayment>(response.data.map(payment => [payment.id, payment]));
                    let unresolved: Set<string> | undefined;
                    if (snapshot) {
                        // A single payment can cover other orders outside the current selection.
                        const missingRelations = new Map<string, Set<string>>();
                        for (const payment of response.data) {
                            for (const { balanceItem } of payment.balanceItemPayments) {
                                const id = balanceItem.orderId;
                                const webshopId = balanceItem.relations.get(BalanceItemRelationType.Webshop)?.id;
                                if (!id || (webshopId && webshopId !== this.webshopManager.preview.id)) {
                                    continue;
                                }
                                const linked = snapshot.byOrder.get(id) ?? [];
                                if (linked.includes(payment.id)) {
                                    continue;
                                }
                                if (webshopId) {
                                    linked.push(payment.id);
                                    snapshot.byOrder.set(id, linked);
                                } else {
                                    // An initially free order can gain a balance item without a webshop relation.
                                    const candidates = missingRelations.get(id) ?? new Set<string>();
                                    candidates.add(payment.id);
                                    missingRelations.set(id, candidates);
                                }
                            }
                        }
                        if (missingRelations.size) {
                            await this.webshopManager.orders.includeStoredPaymentLinks(this.webshopManager.preview.id, missingRelations, snapshot.byOrder, write);
                        }
                        // Grouping can be enabled after this action, before the next sync.
                        // A concurrent sync can remove a failed payment from order.payments during the PATCH.
                        const ids = [...snapshot.byOrder].filter(([, payments]) => payments.some(id => latest.has(id))).map(([id]) => id);
                        if (ids.length) {
                            unresolved = await this.webshopManager.orders.updatePayments(ids, latest, snapshot, write);
                            for (const id of unresolved) {
                                for (const paymentId of snapshot.byOrder.get(id) ?? []) {
                                    latest.delete(paymentId);
                                }
                            }
                        }
                    }
                    return { response, latest, unresolved };
                });
                signal.throwIfAborted();
                for (const order of orders) {
                    let changed = false;
                    const payments = listEnabled ? order.balanceItems.flatMap(item => item.payments.map(({ payment }) => payment)) : order.payments;
                    for (const payment of payments) {
                        const update = latest.get(payment.id);
                        if (!update || (listEnabled && payment.updatedAt > update.updatedAt)) {
                            continue;
                        }
                        payment.set(update);
                        changed = true;
                    }
                    if (changed) {
                        order.updatePricePaid();
                    }
                }
                for (const payment of response.data) {
                    const current = latest.get(payment.id);
                    if (!current) {
                        continue;
                    }
                    if (current !== payment) {
                        payment.set(current);
                    }
                    signal.throwIfAborted();
                    GlobalEventBus.sendEvent('paymentPatch', payment).catch(reportCaughtException('browser.application.event_listener'));
                }
                if (unresolved?.size) {
                    throw new StalePaymentError();
                }
                new Toast($t('%Mb'), 'success').setHide(1000).show();
            } catch (e) {
                if (!signal.aborted) {
                    Toast.fromError(e).show();
                }
            }
        } else {
            new Toast(paid ? $t('%Mc') : orders.length === 1 ? $t('%VL') : $t('%VM'), 'error red').setHide(2000).show();
        }
    }

    async deleteOrders(orders: PrivateOrder[], stillSelected?: () => Promise<boolean>) {
        const signal = this.webshopManager.syncSignal;
        const confirmText = $t('%CJ');
        const description = [$t('%1Fc')];
        if (orders.some(o => o.pricePaid > 0)) {
            description.push($t('Reeds betaalde bedragen worden niet terugbetaald.'));
        }
        if (orders.some(o => o.pricePaid > 0 && o.status !== OrderStatus.Canceled)) {
            description.push($t('Wil de besteller de aankoop annuleren? Annuleer de bestelling dan in plaats van ze te verwijderen.'));
        }
        if (!await CenteredMessage.confirm({
            title: orders.length === 1
                ? $t('%VN', { number: orders[0].number?.toString() ?? '', customer: orders[0].data.customer.name })
                : $t('{count} bestellingen verwijderen?', { count: Formatter.integer(orders.length) }),
            confirmText,
            description: description.join('\n\n'),
            destructive: true,
            requireCheckbox: $t('%1NZ'),
            availabilityDelay: confirmText !== $t('%4X') ? 1_000 : undefined,
        })) {
            return;
        }

        if (!await this.canContinueAfterConfirmation(signal, stillSelected)) {
            return;
        }
        await this.markAs(orders, OrderStatus.Deleted);
    }
}
