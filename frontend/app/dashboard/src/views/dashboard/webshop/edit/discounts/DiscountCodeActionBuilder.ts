import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import type { RecipientChooseOneOption } from '@stamhoofd/components/email/EmailView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { ObjectFetcher } from '@stamhoofd/components/tables/classes/ObjectFetcher.ts';
import { fetchAll } from '@stamhoofd/components/tables/classes/ObjectFetcher.ts';
import type { TableAction, TableActionSelection } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { AsyncTableAction, InMemoryTableAction, MenuTableAction } from '@stamhoofd/components/tables/classes/TableAction.ts';
import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { PrivateWebshop } from '@stamhoofd/structures';
import { CountFilteredRequest, DiscountCode, EmailRecipientSubfilter, ExcelExportType, LimitedFilteredRequest, mergeFilters, PrivateDiscountCode, SortItemDirection } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import { generateDiscountCode } from './discountCodeGenerator';
import { getSelectableWorkbook } from './getSelectableWorkbook';
import { saveDiscountCodes } from './saveDiscountCodes';

export class DiscountCodeActionBuilder {
    navigationActions: NavigationActions;
    webshop: PrivateWebshop;
    $context: SessionContext;
    objectFetcher: ObjectFetcher<PrivateDiscountCode>;
    afterPatch: (discountCodes: PrivateDiscountCode[], deleted?: { id: string }[]) => void;

    constructor(settings: {
        navigationActions: NavigationActions;
        webshop: PrivateWebshop;
        $context: SessionContext;
        objectFetcher: ObjectFetcher<PrivateDiscountCode>;
        afterPatch: (discountCodes: PrivateDiscountCode[], deleted?: { id: string }[]) => void;
    }) {
        this.navigationActions = settings.navigationActions;
        this.webshop = settings.webshop;
        this.$context = settings.$context;
        this.objectFetcher = settings.objectFetcher;
        this.afterPatch = settings.afterPatch;
    }

    getActions(): TableAction<PrivateDiscountCode>[] {
        return [
            new InMemoryTableAction({
                name: $t('%1IY'),
                icon: 'add',
                priority: 10,
                groupIndex: 1,
                needsSelection: false,
                handler: () => {
                    this.addDiscountCode();
                },
            }),
            new InMemoryTableAction({
                name: $t('%ZwT'),
                icon: 'upload',
                priority: 9,
                groupIndex: 1,
                needsSelection: false,
                handler: () => {
                    this.importDiscountCodes();
                },
            }),
            new AsyncTableAction({
                name: $t('%Zu4'),
                icon: 'email',
                priority: 8,
                groupIndex: 1,
                handler: async (selection: TableActionSelection<PrivateDiscountCode>) => {
                    await this.openMail(selection);
                },
            }),
            new AsyncTableAction({
                name: $t('%V8'),
                icon: 'download',
                priority: 7,
                groupIndex: 1,
                allowAutoSelectAll: true,
                handler: async (selection: TableActionSelection<PrivateDiscountCode>) => {
                    await this.exportToExcel(selection);
                },
            }),
            new InMemoryTableAction({
                name: $t('%f9'),
                icon: 'edit',
                priority: 6,
                groupIndex: 1,
                needsSelection: true,
                singleSelection: true,
                handler: (discountCodes: PrivateDiscountCode[]) => {
                    this.editDiscountCode(discountCodes[0]);
                },
            }),
            new MenuTableAction({
                name: $t('%KK'),
                icon: 'copy',
                priority: 5,
                groupIndex: 2,
                needsSelection: true,
                singleSelection: true,
                childActions: [
                    new InMemoryTableAction({
                        name: $t('%sw'),
                        icon: 'copy',
                        needsSelection: true,
                        singleSelection: true,
                        handler: (discountCodes: PrivateDiscountCode[]) => {
                            this.duplicateOnce(discountCodes[0]);
                        },
                    }),
                    new InMemoryTableAction({
                        name: $t('%1dn'),
                        icon: 'copy',
                        needsSelection: true,
                        singleSelection: true,
                        handler: async (discountCodes: PrivateDiscountCode[]) => {
                            await this.duplicateMultiple(discountCodes[0]);
                        },
                    }),
                ],
            }),
            new InMemoryTableAction({
                name: $t('%1eK'),
                icon: 'sync',
                priority: 4,
                groupIndex: 2,
                needsSelection: true,
                singleSelection: true,
                handler: async (discountCodes: PrivateDiscountCode[]) => {
                    await this.copySettingsTo(discountCodes[0]);
                },
            }),
            new InMemoryTableAction({
                name: $t('%CJ'),
                icon: 'trash',
                destructive: true,
                priority: 1,
                groupIndex: 3,
                needsSelection: true,
                allowAutoSelectAll: false,
                handler: async (discountCodes: PrivateDiscountCode[]) => {
                    await this.deleteDiscountCodes(discountCodes);
                },
            }),
        ];
    }

    private buildClone(discountCode: PrivateDiscountCode, code: string): PrivateDiscountCode {
        const cloned = discountCode.clone();
        cloned.id = uuidv4();
        cloned.code = code;
        cloned.email = null;
        cloned.usageCount = 0;
        cloned.reserved = false;
        cloned.createdAt = new Date();
        cloned.updatedAt = new Date();
        return cloned;
    }

    private async patchDiscountCodes(patch: PatchableArrayAutoEncoder<PrivateDiscountCode>) {
        await saveDiscountCodes({
            context: this.$context,
            webshopId: this.webshop.id,
            patch,
            owner: this.navigationActions,
            afterSave: this.afterPatch,
        });
    }

    private patchDiscountCodesInBackground(patch: PatchableArrayAutoEncoder<PrivateDiscountCode>) {
        this.patchDiscountCodes(patch).catch((e: unknown) => {
            Toast.fromError(e).show();
        });
    }

    /**
     * EditDiscountCodeView returns a patch of the object it was given, also for a new one.
     * The server does not merge a patch into a put, so apply it before creating the code.
     */
    private createDiscountCode(discountCode: PrivateDiscountCode, patch: PatchableArrayAutoEncoder<PrivateDiscountCode>) {
        let created = discountCode;
        for (const change of patch.getPatches()) {
            if (change.id === discountCode.id) {
                created = created.patch(change);
            }
        }

        const arr: PatchableArrayAutoEncoder<PrivateDiscountCode> = new PatchableArray();
        arr.addPut(created);
        return this.patchDiscountCodes(arr);
    }

    addDiscountCode() {
        const discountCode = PrivateDiscountCode.create({
            code: '',
            maximumUsage: 1,
        });

        this.navigationActions.present({
            components: [
                AsyncComponent(() => import('./EditDiscountCodeView.vue'), {
                    isNew: true,
                    discountCode,
                    webshop: this.webshop,
                    saveHandler: (patch: PatchableArrayAutoEncoder<PrivateDiscountCode>) => this.createDiscountCode(discountCode, patch),
                }),
            ],
            modalDisplayStyle: 'popup',
        }).catch(reportCaughtException('browser.dashboard.discount_code_action_builder'));
    }

    importDiscountCodes() {
        this.navigationActions.present({
            components: [
                AsyncComponent(() => import('./ImportDiscountCodesView.vue'), {
                    webshop: this.webshop,
                    afterImport: this.afterPatch,
                }),
            ],
            modalDisplayStyle: 'popup',
        }).catch(reportCaughtException('browser.dashboard.discount_code_action_builder'));
    }

    editDiscountCode(discountCode: PrivateDiscountCode) {
        this.navigationActions.present({
            components: [
                AsyncComponent(() => import('./EditDiscountCodeView.vue'), {
                    isNew: false,
                    discountCode,
                    webshop: this.webshop,
                    saveHandler: (patch: PatchableArrayAutoEncoder<PrivateDiscountCode>) => this.patchDiscountCodes(patch),
                }),
            ],
            modalDisplayStyle: 'popup',
        }).catch(reportCaughtException('browser.dashboard.discount_code_action_builder'));
    }

    duplicateOnce(discountCode: PrivateDiscountCode) {
        const cloned = this.buildClone(discountCode, '');

        this.navigationActions.present({
            components: [
                AsyncComponent(() => import('./EditDiscountCodeView.vue'), {
                    isNew: true,
                    discountCode: cloned,
                    webshop: this.webshop,
                    saveHandler: (patch: PatchableArrayAutoEncoder<PrivateDiscountCode>) => this.createDiscountCode(cloned, patch),
                }),
            ],
            modalDisplayStyle: 'popup',
        }).catch(reportCaughtException('browser.dashboard.discount_code_action_builder'));
    }

    async duplicateMultiple(discountCode: PrivateDiscountCode) {
        const remaining = DiscountCode.maxPerWebshop - await this.objectFetcher.fetchCount(new CountFilteredRequest({}));
        if (remaining <= 0) {
            new Toast($t('%1e4', { max: Formatter.integer(DiscountCode.maxPerWebshop) }), 'error red').show();
            return;
        }

        await this.navigationActions.present({
            components: [
                AsyncComponent(() => import('./DuplicateDiscountCodesView.vue'), {
                    maxCount: remaining,
                    saveHandler: (count: number) => {
                        const usedCodes = new Set<string>();
                        const arr: PatchableArrayAutoEncoder<PrivateDiscountCode> = new PatchableArray();

                        for (let i = 0; i < count; i++) {
                            let code = generateDiscountCode();
                            while (usedCodes.has(code)) {
                                code = generateDiscountCode();
                            }
                            usedCodes.add(code);
                            arr.addPut(this.buildClone(discountCode, code));
                        }

                        this.patchDiscountCodesInBackground(arr);
                    },
                }),
            ],
            modalDisplayStyle: 'sheet',
        });
    }

    async copySettingsTo(discountCode: PrivateDiscountCode) {
        const toast = new Toast($t('Kortingscodes laden...'), 'spinner').setHide(null).show();
        let discountCodes: PrivateDiscountCode[];
        try {
            discountCodes = await fetchAll(new LimitedFilteredRequest({
                limit: 100,
                sort: [{ key: 'id', order: SortItemDirection.ASC }],
            }), this.objectFetcher, {
                onProgress: (count, total) => {
                    toast.setProgress(total > 0 ? count / total : null);
                },
            });
        } finally {
            toast.hide();
        }

        this.navigationActions.present({
            components: [
                AsyncComponent(() => import('./CopyDiscountCodeSettingsView.vue'), {
                    discountCode,
                    discountCodes,
                    saveHandler: (patch: PatchableArrayAutoEncoder<PrivateDiscountCode>) => {
                        this.patchDiscountCodesInBackground(patch);
                    },
                }),
            ],
            modalDisplayStyle: 'popup',
        }).catch(reportCaughtException('browser.dashboard.discount_code_action_builder'));
    }

    async deleteDiscountCodes(discountCodes: PrivateDiscountCode[]) {
        const title = discountCodes.length === 1
            ? (discountCodes[0].code ? $t('%Zn2', { name: discountCodes[0].code }) : $t('Deze kortingscode verwijderen?'))
            : $t('%Zvh', { count: discountCodes.length });
        const codes = Formatter.joinLastLimited(discountCodes.map(c => c.code), {
            separator: ', ',
            lastSeparator: ' ' + $t('%M1') + ' ',
            maxLength: 70,
            maxCount: 3,
        });

        if (!await CenteredMessage.confirm({
            title,
            confirmText: $t('%CJ'),
            description: discountCodes.length === 1
                ? $t('%1Fc')
                : $t('%Zw1', { codes }),
            availabilityDelay: 2_000,
        })) {
            return;
        }

        const arr: PatchableArrayAutoEncoder<PrivateDiscountCode> = new PatchableArray();
        for (const discountCode of discountCodes) {
            arr.addDelete(discountCode.id);
        }
        await this.patchDiscountCodes(arr);
    }

    async exportToExcel(selection: TableActionSelection<PrivateDiscountCode>) {
        await this.navigationActions.present({
            components: [
                new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('@stamhoofd/components/export/ExcelExportView.vue'), {
                        type: ExcelExportType.WebshopDiscountCodes,
                        filter: new LimitedFilteredRequest({
                            filter: mergeFilters([selection.filter.filter, {
                                webshopId: this.webshop.id,
                            }]),
                            search: selection.filter.search,
                            sort: selection.filter.sort,
                            limit: selection.filter.limit,
                        }),
                        workbook: getSelectableWorkbook(),
                        configurationId: 'webshop-discount-codes',
                        title: this.webshop.meta.name + ' - ' + $t('%QM'),
                    }),
                }),
            ],
            modalDisplayStyle: 'popup',
        });
    }

    async openMail(selection: TableActionSelection<PrivateDiscountCode>) {
        if (this.webshop.isClosed()) {
            new Toast($t('%Zvi'), 'error red').show();
            return;
        }

        const options: RecipientChooseOneOption[] = [
            {
                type: 'ChooseOne',
                options: [
                    {
                        id: 'discount-codes',
                        name: $t('%QM'),
                        value: [
                            EmailRecipientSubfilter.create({
                                type: EmailRecipientFilterType.WebshopDiscountCodes,
                                filter: mergeFilters([selection.filter.filter, {
                                    webshopId: this.webshop.id,
                                }]),
                                search: selection.filter.search,
                            }),
                        ],
                    },
                ],
            },
        ];

        const displayedComponent = new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('@stamhoofd/components/email/EmailView.vue'), {
                recipientFilterOptions: options,
                defaultSenderId: this.webshop.privateMeta.defaultEmailId,
            }),
        });
        await this.navigationActions.present({
            components: [
                displayedComponent,
            ],
            modalDisplayStyle: 'popup',
        });
    }
}
