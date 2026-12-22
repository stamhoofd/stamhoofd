import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType, Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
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
import type { FetchAllOptions } from '@stamhoofd/components/tables/classes/ObjectFetcher.ts';
import type { TableAction, TableActionSelection } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { AsyncTableAction, checkCollectedSelection, getSelectionIdFilter, InMemoryTableAction, MenuTableAction } from '@stamhoofd/components/tables/classes/TableAction.ts';
import type { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import type { ExcelWorkbookFilter, Platform, PrivateOrderWithTickets, PrivatePayment } from '@stamhoofd/structures';
import { BalanceItemRelationType, EmailRecipientSubfilter, LimitedFilteredRequest, mergeFilters, OrderStatus, OrderStatusHelper, Payment, PaymentGeneral, PaymentMethod, PaymentStatus, PrivateOrder, TicketPrivate } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { MailchimpSyncRequest, MailchimpSyncType } from '@stamhoofd/structures/mailchimp/MailchimpSyncRequest.js';
import { CustomerFieldRequirement } from '@stamhoofd/structures/webshops/CustomerFieldRequirement.js';
import type { WebshopManager } from '../WebshopManager';
import { filterNeedsTickets } from '../orderTicketFilters';
import { compileOrderFilter, StalePaymentError } from '../repositories/WebshopOrdersRepo';
import { OrderRequiredFilterHelper } from './OrderRequiredFilterHelper';
import { useOrderPopupAccess } from './useOrderAccess';
import { getOrderQueryFilter } from './useOrdersObjectFetcher';

type RefreshTickets = () => Promise<PrivateOrderWithTickets[]>;
// Keep each export dialog tied to its own selection, even when two exports overlap.
const ticketRefreshers = new WeakMap<PrivateOrderWithTickets[], RefreshTickets>();

function ticketSelectionChanged() {
    return new SimpleError({
        code: 'ticket_selection_changed',
        message: 'Ticket selection changed during the action',
        human: $t('De tickets zijn gewijzigd. Controleer je selectie en probeer opnieuw.'),
    });
}

class RecipientAction extends AsyncTableAction<PrivateOrder> {
    override isDisabled(hasSelection: boolean, selection: TableActionSelection<PrivateOrder>) {
        return super.isDisabled(hasSelection, selection)
            || (selection.fetcher.preserveExplicitSelection === 'local' && selection.isPageCurrent === null
                && (selection.markedRowsAreSelected === false || filterNeedsTickets(selection.filter.filter)));
    }
}

class TicketSelectionAction extends InMemoryTableAction<PrivateOrderWithTickets> {
    constructor(private readonly builder: OrderActionBuilder, settings: ConstructorParameters<typeof InMemoryTableAction<PrivateOrderWithTickets>>[0]) {
        super(settings);
    }

    // Without explicit choices the export follows the filter, including orders that
    // start matching while the user is choosing columns.
    private async getFilteredExport(selection: TableActionSelection<PrivateOrderWithTickets>, options: FetchAllOptions<PrivateOrderWithTickets>) {
        const { webshopManager } = this.builder;
        const { orders, tickets, syncSignal } = webshopManager;
        const readVersion = () => Promise.all([orders.getChangeToken(), tickets.getChangeToken(true)]);
        let [orderToken, ticketToken] = await readVersion();
        const current = selection.isPageCurrent && await selection.isPageCurrent();
        // A page without a ticket filter only checks the order version. Its scans may be stale.
        let items = current && filterNeedsTickets(selection.filter.filter) ? selection.cachedAllValues?.slice() : undefined;
        let fetched = false;
        const refresh = async (progress?: FetchAllOptions<PrivateOrderWithTickets>) => {
            for (let attempt = 0; attempt <= 2; attempt++) {
                syncSignal.throwIfAborted();
                const [nextOrders, nextTickets] = await readVersion();
                await webshopManager.assertCachedOrderAccess(syncSignal);
                const changed = orderToken !== nextOrders || ticketToken !== nextTickets;
                if (items && !changed) {
                    return items;
                }
                if (attempt === 2) {
                    break;
                }
                if (changed || (!fetched && !current)) {
                    selection.invalidateQuery?.(true);
                }
                items = await this.fetchAll(new LimitedFilteredRequest({ ...selection.filter }), selection.fetcher, progress);
                orderToken = nextOrders;
                ticketToken = nextTickets;
                fetched = true;
            }
            throw ticketSelectionChanged();
        };
        const initial = await refresh(options);
        ticketRefreshers.set(initial, () => refresh());
        return { items: initial, wereItemsFetched: fetched };
    }

    override async getSelection(selection: TableActionSelection<PrivateOrderWithTickets>, options: FetchAllOptions<PrivateOrderWithTickets>) {
        const { webshopManager, organizationManager, platform } = this.builder;
        if (!selection.explicitGroupSelection && !selection.fetcher.getBulkSort?.(selection.filter.sort)
            && !manualFeatureFlag('table-list-view', organizationManager.$context, platform)) {
            return super.getSelection(selection, options);
        }

        if (selection.markedRowsAreSelected === null && this.allowAutoSelectAll) {
            return this.getFilteredExport(selection, options);
        }

        const filter = getOrderQueryFilter(selection.filter);
        const needsTickets = filterNeedsTickets(filter);
        const matches = filter ? compileOrderFilter(filter) : null;
        // Local scans update visible rows in place, but can miss a hidden order from an earlier page.
        const { tickets, syncSignal } = webshopManager;
        const db = await webshopManager.database.get();
        let changedOrders = tickets.captureLocalVersion(db);
        // A local undo can add a match outside the original set, even if none of its tickets changed.
        const checkMembership = matches !== null && selection.markedRowsAreSelected === false;
        const readVersion = () => Promise.all([
            tickets.getChangeToken(checkMembership && needsTickets),
            webshopManager.orders.getChangeToken(),
        ]);
        let [version, orderVersion] = await readVersion();
        const result = await super.getSelection(selection, options);
        if (checkMembership && result.items.length) {
            selection.rememberSelection?.(result.items.map(order => order.id));
        }
        // A cached detail can predate both tokens, including the cart referenced by its tickets.
        let cached = !result.wereItemsFetched;
        // The live table array can outlast the dialog and retain every later scan through the refresher.
        let orders = result.items === selection.cachedAllValues ? result.items.slice() : result.items;
        const refresh: RefreshTickets = async () => {
            // Another tab can scan while the column dialog is open. Only local writes identify affected orders.
            for (let attempt = 0; attempt <= 2; attempt++) {
                syncSignal.throwIfAborted();
                const [current, currentOrders] = await readVersion();
                await webshopManager.assertCachedOrderAccess(syncSignal);
                const orderChanged = currentOrders !== orderVersion;
                const changed = cached || orderChanged || current !== version ? orders : changedOrders(orders);
                if (!changed.length) {
                    // The dialog can retry an export with the original selection.
                    return matches ? orders.filter(matches) : orders;
                }
                if (attempt === 2) {
                    break;
                }
                const next = tickets.captureLocalVersion(db);
                if (orderChanged || (needsTickets && current !== version)) {
                    if (checkMembership && selection.onStaleSelection) {
                        // Removing orders is safe. A later action must not inherit new matches.
                        const original = new Set(orders.map(order => order.id));
                        let retained = 0;
                        const count = await selection.fetcher.fetchCount(selection.filter, {
                            signal: syncSignal,
                            versionSignal: new AbortController().signal,
                            uncollapsedQuery: selection.filter,
                            onMatch: (id) => {
                                if (original.has(id)) {
                                    retained++;
                                }
                            },
                        });
                        syncSignal.throwIfAborted();
                        if (retained !== count) {
                            selection.onStaleSelection();
                        }
                    }
                    selection.invalidateQuery?.(true);
                }
                if (orderChanged || cached) {
                    // A replacement ticket can refer to a new cart item. Keep the original IDs and order.
                    const refreshed: PrivateOrderWithTickets[] = [];
                    await webshopManager.streamOrdersWithPatchedTickets({
                        ids: orders.map(order => order.id),
                        signal: syncSignal,
                        withTickets: false,
                        callback: order => refreshed.push(order),
                    });
                    if (refreshed.length !== orders.length || refreshed.some(order => order.status === OrderStatus.Deleted)) {
                        throw ticketSelectionChanged();
                    }
                    await tickets.refreshOrders(refreshed, db, syncSignal);
                    orders = refreshed;
                } else {
                    await tickets.refreshOrders(changed, db, syncSignal);
                }
                changedOrders = next;
                cached = false;
                version = current;
                orderVersion = currentOrders;
            }
            throw ticketSelectionChanged();
        };
        result.items = await refresh();
        ticketRefreshers.set(result.items, refresh);
        return result;
    }
}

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
                handler: async (orders: PrivateOrder[]) => {
                    await this.markAs(orders, status);
                },
            });
        });
    }

    getTicketStatusActions(): TableAction<PrivateOrderWithTickets>[] {
        return [true, false].map(scan => new TicketSelectionAction(this, {
            name: scan ? $t('%V1') : $t('%1MZ'),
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

    getActions(options?: { includeAdd: boolean }): TableAction<PrivateOrderWithTickets>[] {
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
                enabled: () => this.webshopManager.hasWrite,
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

            new RecipientAction({
                name: $t('%Gb'),
                enabled: () => this.webshopManager.hasRead,
                icon: 'send',
                priority: 10,
                groupIndex: 3,
                handler: async (selection: TableActionSelection<PrivateOrder>) => {
                    const recipients = await this.getRecipients(selection);
                    if (recipients) {
                        await this.openMail(recipients);
                    }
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

            new TicketSelectionAction(this, {
                name: $t('%V8'),
                enabled: () => this.webshopManager.hasRead,
                icon: 'download',
                priority: 8,
                groupIndex: 3,
                handler: async (orders: PrivateOrderWithTickets[]) => {
                    await this.exportToExcel(orders);
                },
            }),

            ...(isMailchimpReady(this.organizationManager.$context, this.platform, this.organizationManager.organization)
                ? [new RecipientAction({
                        name: $t('%Zv8'),
                        icon: 'sync',
                        priority: 7,
                        groupIndex: 3,
                        handler: async (selection: TableActionSelection<PrivateOrder>) => {
                            const recipients = await this.getRecipients(selection);
                            if (recipients) {
                                await this.syncWithMailchimp(recipients);
                            }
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

    private async getRecipients(selection: TableActionSelection<PrivateOrder>) {
        const pin = selection.markedRowsAreSelected === false || filterNeedsTickets(selection.filter.filter);
        if (selection.fetcher.preserveExplicitSelection !== 'local' || !pin) {
            return selection;
        }
        if (selection.isPageCurrent === null) {
            return;
        }
        // The server may have new orders or still be waiting for local scans.
        const ids: string[] = [];
        const signal = this.webshopManager.syncSignal;
        const count = await selection.fetcher.fetchCount(selection.filter, {
            signal, versionSignal: new AbortController().signal, uncollapsedQuery: selection.filter,
            onMatch: id => ids.push(id),
        });
        signal.throwIfAborted();
        if (count !== ids.length) {
            return;
        }
        if (selection.isPageCurrent && !await checkCollectedSelection(selection, ids)) {
            selection.onStaleSelection?.();
            selection.invalidateQuery?.(true);
            return;
        }
        if (!ids.length) {
            return;
        }
        const filter = mergeFilters([OrderRequiredFilterHelper.getDefault(this.webshopManager.preview.id), getSelectionIdFilter(ids, true)]);
        return { ...selection, filter: new LimitedFilteredRequest({ filter, limit: selection.filter.limit }) };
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

        const refresh = ticketRefreshers.get(orders);
        let excludeCanceled = false;
        const hasCanceledOrders = !!orders.find(o => o.status === OrderStatus.Canceled);
        const hasNotCanceled = !!orders.find(o => o.status !== OrderStatus.Canceled);
        if (hasCanceledOrders && hasNotCanceled) {
            const confirmText = $t('%VD');
            excludeCanceled = await CenteredMessage.confirm({
                title: $t('%VC'),
                confirmText,
                description: $t('%VE'),
                cancelText: $t('%VF'),
                destructive: true,
                availabilityDelay: confirmText !== $t('%4X') ? 1_000 : undefined,
            });
        }

        // Refresh the complete selection even when the workbook omits canceled orders.
        const workbookOrders = (selected: PrivateOrderWithTickets[]) => excludeCanceled
            ? selected.filter(order => order.status !== OrderStatus.Canceled)
            : selected;
        const currentOrders = async () => {
            const current = workbookOrders(refresh ? await refresh() : orders);
            if (orders.length && !current.length) {
                throw ticketSelectionChanged();
            }
            return current;
        };

        const { getSelectableWorkbook } = await import('./excel/getSelectableWorkbook');
        await assertAccess();

        const chooseColumns = manualFeatureFlag('webshop-orders-excel-export-ui', this.organizationManager.$context, this.platform);
        const { workbook, sheets } = getSelectableWorkbook(webshop, workbookOrders(orders), organization, { includeTickets: chooseColumns });
        if (!chooseColumns) {
            // Export immediately with all columns and sheets, without the settings UI
            // (same behaviour as before the settings UI existed, so without the tickets sheet)
            const { exportOrdersToExcel } = await import('./excel/exportOrdersToExcel');

            // Keep the file as it was before the categories existed: only the header row
            for (const sheet of workbook.sheets) {
                sheet.withCategoryRow = false;
            }

            await assertAccess();
            await exportOrdersToExcel({ webshop, orders: await currentOrders(), sheets, filter: workbook.getFilter(), assertAccess });
            return;
        }

        await this.present({
            components: [
                new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('@stamhoofd/components/export/ExcelExportView.vue'), {
                        workbook,
                        configurationId: 'webshop-orders-' + webshop.id,
                        localExporter: async (workbookFilter: ExcelWorkbookFilter) => {
                            const { exportOrdersToExcel } = await import('./excel/exportOrdersToExcel');
                            await assertAccess();
                            await exportOrdersToExcel({ webshop, orders: await currentOrders(), sheets, filter: workbookFilter, assertAccess });
                        },
                    }),
                }),
            ],
            modalDisplayStyle: 'popup',
        });
    }

    async markAs(orders: PrivateOrder[], status: OrderStatus) {
        const signal = this.webshopManager.syncSignal;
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

            if (status === OrderStatus.Canceled) {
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
        if (!await CenteredMessage.confirm({
            title: orders.length === 1
                ? $t('%VN', { number: orders[0].number?.toString() ?? '', customer: orders[0].data.customer.name })
                : $t('%1Ng'),
            confirmText,
            description: $t('%1Fc'),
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
