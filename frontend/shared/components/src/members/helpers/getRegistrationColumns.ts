import { Column } from '#tables/classes/Column.ts';
import { getJudicialRecordStatusStyle } from '#members/helpers/getJudicialRecordStatusStyle.ts';
import type { ContextPermissions } from '@stamhoofd/frontend-session/ContextPermissions';
import type { AppType, Group, GroupCategoryTree, GroupPrice, Organization, Platform, PlatformRegistration, RecordAnswer } from '@stamhoofd/structures';
import type { Language } from '@stamhoofd/types/Language';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { ContinuousMembershipStatus, getGroupTypeName, GroupType, JudicialRecordHelper, JudicialRecordStatus, LanguageHelper, MembershipStatus, RecordCheckboxAnswer } from '@stamhoofd/structures';
import { GroupPriceOrder } from '@stamhoofd/structures/GroupPriceOrder.js';
import { Formatter, Sorter } from '@stamhoofd/utility';
import { birthYearColumn, formatContinuousMembership, OptionMenuColumn } from './getMemberColumns';

type ObjectType = PlatformRegistration;

export function getRegistrationColumns({ platform, organization, dateRange, group, groups, filterPeriodId, auth, category, app, waitingList, financialRead, hasCustomFilter }: { platform: Platform; organization: Organization | null; dateRange?: { start: Date; end: Date } | null; group?: Group | null; groups: Group[]; filterPeriodId: string; periodId?: string | null; auth: ContextPermissions; category?: GroupCategoryTree | null; app: AppType | 'auto'; waitingList: boolean | null; financialRead: boolean; hasCustomFilter?: boolean }) {
    const isPlatform = STAMHOOFD.userMode === 'platform';
    const showLanguage = organization ? organization.language === null : platform.language === null;

    // Behind the right rather than behind access to the member: the status says something about a person
    // that reading their file does not by itself entitle anyone to.
    const asksForJudicialRecord
        = JudicialRecordHelper.asksForExtract({ platform, organization })
        && auth.hasAccessRight(AccessRight.MemberViewJudicialRecord);

    const allColumns: (Column<ObjectType, any> | null)[] = [
        new Column<ObjectType, string>({
            id: 'member.memberNumber',
            name: $t('%19j'),
            headerName: '#',
            getValue: registration => registration.member.member.details.memberNumber ?? '',
            getStyle: val => val ? '' : 'gray',
            format: val => val ? val : $t('%1FW'),
            minimumWidth: 100,
            recommendedWidth: 150,
            grow: true,
            allowSorting: true,
            enabled: false,
        }),

        new Column<ObjectType, string>({
            id: 'member.name',
            name: $t('%1Os'),
            getValue: registration => registration.member.member.name,
            minimumWidth: 100,
            recommendedWidth: 200,
            grow: true,
        }),

        new Column<ObjectType, Date | null>({
            id: 'member.birthDay',
            name: $t('%17w'),
            getValue: registration => registration.member.member.details.birthDay,
            format: date => date ? Formatter.dateNumber(date, true) : '',
            minimumWidth: 50,
            recommendedWidth: 170,
            enabled: false,
        }),
        birthYearColumn<ObjectType>('member.birthYear', registration => registration.member.member.details.trackedBirthYear),
        new Column<ObjectType, number | null>({
            id: 'member.age',
            name: $t('%9S'),
            getValue: registration => registration.member.member.details.age,
            format: (age, width) => age ? (width <= 60 ? Formatter.integer(age) : (Formatter.integer(age) + ' ' + $t('%Hp'))) : $t('%15v'),
            minimumWidth: 50,
            recommendedWidth: 120,
            enabled: false,
        }),
        ...(showLanguage
            ? [
                    new Column<ObjectType, Language | null>({
                        id: 'member.language',
                        name: $t('%14T'),
                        allowSorting: false,
                        getValue: registration => registration.member.member.details.language,
                        format: language => language ? LanguageHelper.getNativeName(language) : $t('%Zni'),
                        getStyle: language => language ? '' : 'gray',
                        minimumWidth: 50,
                        recommendedWidth: 120,
                        enabled: false,
                    }),
                ]
            : []),

        isPlatform
            ? new Column<ObjectType, { status: MembershipStatus; hasFutureMembership: boolean }>({
                    id: 'member.membership',
                    name: $t('%1Ny'),
                    getValue: (registration) => {
                        return {
                            status: registration.member.membershipStatus,
                            hasFutureMembership: registration.member.hasFutureMembership,
                        };
                    },
                    format: ({ status }) => {
                        switch (status) {
                            case MembershipStatus.Trial:
                                return $t('%1IH');
                            case MembershipStatus.Active:
                                return $t('%1H0');
                            case MembershipStatus.Expiring:
                                return $t('%7F');
                            case MembershipStatus.Temporary:
                                return $t('%zU');
                            case MembershipStatus.Inactive:
                                return $t('%zV');
                        }
                    },
                    getStyle: ({ status, hasFutureMembership }) => {
                        switch (status) {
                            case MembershipStatus.Trial:
                                return 'secundary';
                            case MembershipStatus.Active:
                                return 'success';
                            case MembershipStatus.Expiring:
                                return 'warn';
                            case MembershipStatus.Temporary:
                                return 'secundary';
                            case MembershipStatus.Inactive: {
                                if (hasFutureMembership) {
                                    return 'warn';
                                }

                                return 'error';
                            }
                        }
                    },
                    minimumWidth: 120,
                    recommendedWidth: 140,
                    allowSorting: false,
                    enabled: !group || group.type !== GroupType.WaitingList,
                })
            : null,
        isPlatform && dateRange !== null
            ? new Column<ObjectType, ContinuousMembershipStatus>({
                    id: 'member.continuousMembership',
                    name: $t('%1IM'),
                    getValue: registration => registration.member.getContinuousMembershipStatus(dateRange!),
                    format: formatContinuousMembership,
                    getStyle: (status) => {
                        switch (status) {
                            case ContinuousMembershipStatus.Full:
                                return 'success';
                            case ContinuousMembershipStatus.Partial:
                                return 'warn';
                            case ContinuousMembershipStatus.None:
                                return 'error';
                        }
                    },
                    minimumWidth: 120,
                    recommendedWidth: 140,
                    allowSorting: false,
                    enabled: false,
                })
            : null,
        asksForJudicialRecord
            ? new Column<ObjectType, JudicialRecordStatus>({
                    id: 'member.judicialRecordStatus',
                    allowSorting: false,
                    name: $t('%aEG'),
                    enabled: false,
                    getValue: registration => registration.member.judicialRecord.status,
                    format: status => JudicialRecordHelper.getStatusName(status),
                    getStyle: status => getJudicialRecordStatusStyle(status),
                    minimumWidth: 100,
                    recommendedWidth: 180,
                })
            : null,
        new Column<ObjectType, string[]>({
            id: 'member.responsibilities',
            legacyId: $t('%7D'),
            name: $t('%7D'),
            allowSorting: false,
            getValue: registration => registration.member.getResponsibilities({ organization: organization ?? undefined }).map(l => l.getName(registration.member, false)),
            format: (list) => {
                if (list.length === 0) {
                    return $t('%1FW');
                }
                return list.join(', ');
            },
            getStyle: list => list.length === 0 ? 'gray' : '',
            minimumWidth: 100,
            recommendedWidth: 200,
            enabled: false,
        }),
        new Column<ObjectType, string[]>({
            id: 'member.accounts',
            legacyId: $t('%1o'),
            name: $t('%1o'),
            allowSorting: false,
            getValue: registration => registration.member.patchedMember.users.filter(u => u.hasAccount).map(u => u.email),
            format: (accounts) => {
                if (accounts.length === 0) {
                    return $t('%zW');
                }
                return accounts.join(', ');
            },
            getStyle: accounts => accounts.length === 0 ? 'gray' : '',
            minimumWidth: 100,
            recommendedWidth: 200,
            enabled: false,
        }),
    ];

    // A custom filter replaces the required group filter. Historical registrations
    // can still have different prices when only one price is configured today.
    const priceColumn = {
        id: 'groupPrice',
        name: $t('%62'),
        getValue: (registration: ObjectType) => registration.groupPrice,
        format: (price: GroupPrice) => price.name.toString(),
        minimumWidth: 100,
        recommendedWidth: 300,
        enabled: !!group && group.settings.prices.length > 1,
    };
    // Grouping sends the ids of all prices in the URL of every next page, plus a filter for each collapsed
    // price. With too many prices the server refuses that URL and the list stops loading.
    if (group && !hasCustomFilter && group.settings.prices.length <= 40) {
        const order = new GroupPriceOrder(group.settings.prices.map(price => price.id));
        allColumns.push(new Column<ObjectType, GroupPrice>({
            ...priceColumn,
            compare: (a, b) => order.compare(a.id, b.id),
            group: {
                sortKey: order.sortKey,
                getDirectionLabels: () => ({ ASC: $t('Zoals ingesteld'), DESC: $t('Omgekeerd') }),
                getName: price => (group.settings.prices.find(p => p.id === price.id) ?? price).name.toString() || $t('Onbekend'),
                getFilter: price => ({ groupPrice: { id: price.id } }),
            },
        }));
    } else {
        allColumns.push(new Column<ObjectType, GroupPrice>(priceColumn));
    }

    if (group) {
        for (const optionMenu of group.settings.optionMenus) {
            allColumns.push(new OptionMenuColumn<ObjectType>(optionMenu, registration => [registration]));
        }

        for (const category of group.settings.recordCategories) {
            for (const record of category.getAllRecords()) {
                allColumns.push(
                    new Column<ObjectType, RecordAnswer | null>({
                        id: 'record-' + record.id,
                        isListValueEmpty: answer => !answer || (!(answer instanceof RecordCheckboxAnswer) && answer.isEmpty),
                        allowSorting: false,
                        name: record.name.toString(),
                        getValue: (registration) => {
                            const answer = registration.recordAnswers.get(record.id);
                            if (answer) {
                                return answer;
                            }
                            return null;
                        },
                        format: (answer) => {
                            if (answer === null) {
                                return $t('%zX');
                            }
                            return answer.stringValue;
                        },
                        getStyle: answer => answer === null || answer.isEmpty ? 'gray' : '',
                        minimumWidth: 100,
                        recommendedWidth: 200,
                        enabled: false,
                    }),
                );
            }
        }
    }

    if (groups.length) {
        allColumns.push(
            new Column<ObjectType, string[]>({
                id: 'missing-record-categories',
                allowSorting: false,
                name: $t('%8s'),
                getValue: (registration) => {
                    const scope = {
                        checkPermissions: {
                            user: auth.user!,
                            level: PermissionLevel.Read,
                        },
                    };

                    return registration.getMissingData(scope);
                },
                format: prices => Formatter.capitalizeFirstLetter(Formatter.joinLast(prices, ', ', ' ' + $t('%M1') + ' ') || $t('%1FW')),
                getStyle: prices => prices.length === 0 ? 'gray' : '',
                minimumWidth: 100,
                recommendedWidth: 300,
                enabled: false,
            }),
        );
    }

    if (app === 'admin' || (group && group.settings.requireOrganizationIds.length !== 1 && group.type === GroupType.EventRegistration && auth.hasSomePlatformAccess())) {
        allColumns.push(
            new Column<ObjectType, Organization | undefined>({
                id: 'organization.name',
                allowSorting: true,
                name: group && group.settings.requireOrganizationIds.length !== 1 && group.type === GroupType.EventRegistration ? $t('%cL') : $t('%1PI'),
                description: $t('%1Jh'),
                getValue: registration => registration.member.family.getOrganization(registration.group.organizationId),
                format: organization => organization?.name ?? $t('%Gr'),
                getStyle: organization => !organization ? 'gray' : '',
                minimumWidth: 100,
                recommendedWidth: 300,
                enabled: app === 'admin',
            }),
        );

        allColumns.push(
            new Column<ObjectType, Organization | undefined>({
                id: 'organization.uri',
                allowSorting: true,
                name: group && group.settings.requireOrganizationIds.length !== 1 && group.type === GroupType.EventRegistration ? $t('%1KP') : $t('%1O1'),
                description: $t('%1Ji'),
                getValue: registration => registration.member.family.getOrganization(registration.group.organizationId),
                format: organization => organization?.uri ?? $t('%Gr'),
                getStyle: organization => !organization ? 'gray' : '',
                minimumWidth: 50,
                recommendedWidth: 100,
                enabled: false,
            }),
        );

        allColumns.push(
            new Column<ObjectType, Organization | null>({
                id: 'member.organization',
                allowSorting: false,
                name: $t('%Zxl'),
                description: $t('%Zxk'),
                getValue: registration => registration.member.getPrimaryOrganization({ periodId: filterPeriodId }),
                format: organization => organization?.name ?? $t('%5D'),
                getStyle: organization => !organization ? 'gray' : '',
                minimumWidth: 100,
                recommendedWidth: 300,
                enabled: app === 'admin',
            }),
        );

        allColumns.push(
            new Column<ObjectType, Organization | null>({
                id: 'member.uri',
                allowSorting: false,
                name: $t('%Zxn'),
                description: $t('%Zxi'),
                getValue: registration => registration.member.getPrimaryOrganization({ periodId: filterPeriodId }),
                format: organization => organization?.uri ?? $t('%1FW'),
                getStyle: organization => !organization ? 'gray' : '',
                minimumWidth: 50,
                recommendedWidth: 100,
                enabled: false,
            }),
        );

        allColumns.push(
            new Column<ObjectType, Organization[]>({
                id: 'member.organizations',
                allowSorting: false,
                name: $t('%1KQ'),
                description: $t('%1Jj'),
                getValue: registration => registration.member.filterOrganizations({ periodId: filterPeriodId, types: [GroupType.Membership] }),
                format: organizations => Formatter.joinLast(organizations.map(o => o.name).sort(), ', ', ' ' + $t('%M1') + ' ') || $t('%5D'),
                getStyle: organizations => organizations.length === 0 ? 'gray' : '',
                minimumWidth: 100,
                recommendedWidth: 300,
                enabled: false,
            }),
        );

        allColumns.push(
            new Column<ObjectType, Organization[]>({
                id: 'member.uris',
                allowSorting: false,
                name: $t('%1KR'),
                description: $t('%1Jk'),
                getValue: registration => registration.member.filterOrganizations({ periodId: filterPeriodId, types: [GroupType.Membership] }),
                format: organizations => Formatter.joinLast(organizations.map(o => o.uri).sort(), ', ', ' ' + $t('%M1') + ' ') || $t('%1FW'),
                getStyle: organizations => organizations.length === 0 ? 'gray' : '',
                minimumWidth: 100,
                recommendedWidth: 300,
                enabled: false,
            }),
        );
    }

    // Who has paid?
    if (group && group.type === GroupType.EventRegistration && group.settings.allowRegistrationsByOrganization) {
        allColumns.push(
            new Column<ObjectType, string | null>({
                id: 'groupRegistration',
                isListValueEmpty: () => false,
                allowSorting: false,
                name: $t('%8t'),
                getValue: (registration) => {
                    if (registration.payingOrganizationId) {
                        const organization = registration.member.organizations.find(o => o.id === registration.payingOrganizationId);
                        return organization ? organization.name : $t('%Gr');
                    }
                    return null;
                },
                format: organizationName => organizationName || $t('%18s'),
                getStyle: organizationName => organizationName === null ? 'gray' : '',
                minimumWidth: 100,
                recommendedWidth: 300,
                enabled: false,
            }),
        );
    }

    if (groups.find(g => g.settings.trialDays)) {
        allColumns.push(
            new Column<ObjectType, Date | null>({
                id: 'trialUntil',
                name: $t('%1IH'),
                allowSorting: true,
                getValue: (registration) => {
                    if (registration.trialUntil && registration.trialUntil > new Date()) {
                        return new Date(registration.trialUntil.getTime());
                    }
                    return null;
                },
                format: (v, width) => {
                    if (!v) {
                        return $t('%1FW');
                    }
                    return $t('%ze') + ' ' + (width < 200 ? Formatter.dateNumber(v) : Formatter.date(v));
                },
                getStyle: v => v === null ? 'gray' : 'secundary',
                minimumWidth: 80,
                recommendedWidth: 160,
            }),
        );
    }

    allColumns.push(
        new Column<ObjectType, Date | null>({
            id: 'startDate',
            name: $t('%1Of'),
            allowSorting: true,
            getValue: (registration) => {
                const startDate = registration.startDate;
                if (startDate === null) {
                    return null;
                }

                return new Date(startDate.getTime());
            },
            format: (v, width) => v ? (width < 200 ? (width < 140 ? Formatter.dateNumber(v, false) : Formatter.dateNumber(v, true)) : (width > 240 ? Formatter.dateTime(v) : Formatter.date(v, true))) : $t('%Gr'),
            getStyle: v => v === null ? 'gray' : '',
            minimumWidth: 80,
            recommendedWidth: 200,
            enabled: false,
        }),
    );

    allColumns.push(
        new Column<ObjectType, Date | null>({
            id: 'endDate',
            name: $t('%1P8'),
            allowSorting: true,
            getValue: (registration) => {
                const endDate = registration.endDate;
                if (endDate === null) {
                    return null;
                }

                return new Date(endDate.getTime());
            },
            format: (v, width) => v ? (width < 200 ? (width < 140 ? Formatter.dateNumber(v, false) : Formatter.dateNumber(v, true)) : (width > 240 ? Formatter.dateTime(v) : Formatter.date(v, true))) : $t('%Gr'),
            getStyle: v => v === null ? 'gray' : '',
            minimumWidth: 80,
            recommendedWidth: 200,
            enabled: false,
        }),
    );

    if (waitingList) {
        allColumns.push(
            new Column<ObjectType, string[]>({
                id: 'registrationInvitations',
                legacyId: $t('%1UD'),
                name: $t('%1UD'),
                enabled: true,
                // todo?
                allowSorting: false,
                getValue: (v) => {
                    if (organization) {
                        return v.member.member.registrationInvitations.filter(r => r.organizationId === organization.id).map(i => i.group.name.toString());
                    }
                    return v.member.member.registrationInvitations.map(i => i.group.name.toString());
                },
                format: (v) => {
                    if (v.length === 0) {
                        return $t('%1QP');
                    }
                    return Formatter.joinLast(v.sort(), ', ', ' ' + $t('%M1') + ' ');
                },
                getStyle: v => v.length === 0 ? 'gray' : '',
                minimumWidth: 100,
                recommendedWidth: 200,
            }),
        );
    }

    allColumns.push(
        new Column<ObjectType, Date | null>({
            id: 'registeredAt',
            name: waitingList ? $t('%zf') : $t('%zg'),
            allowSorting: true,
            getValue: registration => registration.registeredAt,
            format: (v, width) => v ? (width < 200 ? (width < 140 ? Formatter.dateNumber(v, false) : Formatter.dateNumber(v, true)) : (width > 240 ? Formatter.dateTime(v) : Formatter.date(v, true))) : $t('%Gr'),
            getStyle: v => v === null ? 'gray' : '',
            minimumWidth: 80,
            recommendedWidth: 220,
        }),
    );

    allColumns.push(
        new Column<ObjectType, Date>({
            id: 'member.createdAt',
            name: $t('%1IG'),
            allowSorting: true,
            getValue: registration => registration.member.member.createdAt,
            format: (v, width) => width < 200 ? (width < 140 ? Formatter.dateNumber(v, false) : Formatter.dateNumber(v, true)) : (width > 240 ? Formatter.dateTime(v) : Formatter.date(v, true)),
            getStyle: v => v === null ? 'gray' : '',
            minimumWidth: 80,
            recommendedWidth: 220,
            enabled: false,
        }),
    );

    if (!waitingList && financialRead) {
        allColumns.push(
            new Column<ObjectType, number>({
                id: 'registrationCachedBalance.price',
                name: $t('%1IP'),
                allowSorting: true,
                getValue: (registration) => {
                    return registration.balances.reduce((sum, r) => sum + (r.amountOpen + r.amountPaid + r.amountPending), 0);
                },
                format: (outstandingBalance) => {
                    if (outstandingBalance < 0) {
                        return Formatter.price(outstandingBalance);
                    }
                    if (outstandingBalance <= 0) {
                        return $t('%1Mn');
                    }
                    return Formatter.price(outstandingBalance);
                },
                getStyle: v => v === 0 ? 'gray' : (v < 0 ? 'negative' : ''),
                minimumWidth: 70,
                recommendedWidth: 80,
                enabled: false,
            }),
        );

        allColumns.push(
            new Column<ObjectType, number>({
                id: 'registrationCachedBalance.toPay',
                name: $t('%m0'),
                description: $t('%183'),
                allowSorting: true,
                getValue: (registration) => {
                    return registration.balances.reduce((sum, r) => sum + (r.amountOpen + r.amountPending), 0);
                },
                format: (outstandingBalance) => {
                    if (outstandingBalance < 0) {
                        return Formatter.price(outstandingBalance);
                    }
                    if (outstandingBalance <= 0) {
                        return $t('%1OD');
                    }
                    return Formatter.price(outstandingBalance);
                },
                getStyle: v => v === 0 ? 'gray' : (v < 0 ? 'negative' : ''),
                minimumWidth: 70,
                recommendedWidth: 120,
                enabled: false,
            }),
        );
    }

    if (organization !== null && financialRead) {
        allColumns.push(
            new Column<ObjectType, number>({
                id: 'memberCachedBalance.amountOpen',
                name: $t('%76'),
                description: $t('%184'),
                allowSorting: true,
                isListValueEmpty: amount => amount === 0,
                getValue: v => v.member.member.balances.reduce((sum, r) => sum + (r.amountOpen), 0),
                format: (outstandingBalance) => {
                    return Formatter.price(outstandingBalance);
                },
                getStyle: v => v === 0 ? 'gray' : (v < 0 ? 'negative' : ''),
                minimumWidth: 70,
                recommendedWidth: 200,
                enabled: false,
            }),
        );
    }

    if (category) {
        allColumns.push(
            new Column<ObjectType, Group[]>({
                id: 'category',
                allowSorting: false,
                name: waitingList ? $t('%1IQ') : (category.settings.name || $t('%1EI')),
                getValue: (registration) => {
                    if (!category) {
                        return [];
                    }
                    const groups = category.getAllGroups();
                    const memberGroups = registration.member.filterGroups({ groups: groups, periodId: filterPeriodId });
                    const getIndex = (g: Group) => groups.findIndex(_g => _g.id === g.id);
                    return memberGroups.sort((a, b) => Sorter.byNumberValue(getIndex(b), getIndex(a)));
                },
                format: (groups) => {
                    if (groups.length === 0) {
                        return $t('%1FW');
                    }
                    return groups.map(g => g.settings.name).join(', ');
                },
                getStyle: groups => groups.length === 0 ? 'gray' : '',
                minimumWidth: 100,
                recommendedWidth: 300,
                enabled: false,
            }),
        );
    }

    // An activity or waiting list is open to several age groups: show in which ones the member is registered.
    if (group && group.type !== GroupType.Membership) {
        allColumns.push(
            new Column<ObjectType, Group[]>({
                id: 'member.groups',
                allowSorting: false,
                name: $t('%P4'),
                description: waitingList
                    ? $t('De leeftijdsgroepen waarin het lid is ingeschreven tijdens het werkjaar van deze wachtlijst')
                    : $t('De leeftijdsgroepen waarin het lid is ingeschreven tijdens het werkjaar van deze activiteit'),
                getValue: (registration) => {
                    let memberGroups = registration.member.filterGroups({ periodId: filterPeriodId, types: [GroupType.Membership] });
                    if (app === 'admin') {
                        memberGroups = memberGroups.filter(g => g.defaultAgeGroupId !== null);
                    }
                    return memberGroups.sort((a, b) => Sorter.byStringValue(a.settings.name.toString(), b.settings.name.toString()));
                },
                format: (groups) => {
                    if (groups.length === 0) {
                        return $t('%1FW');
                    }
                    return groups.map(g => g.settings.name.toString()).join(', ');
                },
                getStyle: groups => groups.length === 0 ? 'gray' : '',
                minimumWidth: 100,
                recommendedWidth: 300,
                enabled: false,
            }),
        );
    }

    if (!group) {
        allColumns.push(...[
            new Column<ObjectType, string | null>({
                id: 'group.defaultAgeGroup',
                // todo?
                allowSorting: false,
                name: $t('%wI'),
                getValue: (registration) => {
                    return registration.group.defaultAgeGroupId;
                },
                format: (g) => {
                    if (!g) {
                        return $t('%1FW');
                    }
                    return platform.config.defaultAgeGroups.find(a => a.id === g)?.name.toString() || $t('%Gr');
                },
                getStyle: g => !g ? 'gray' : '',
                minimumWidth: 100,
                recommendedWidth: 300,
                enabled: !group,
            }),
            new Column<ObjectType, Group>({
                id: 'group.name',
                allowSorting: true,
                name: $t('%1IL'),
                getValue: (registration) => {
                    return registration.group;
                },
                format: (g) => {
                    return g.settings.name.toString();
                },
                minimumWidth: 100,
                recommendedWidth: 300,
                enabled: !group,
            }),
            groups.length === 0 || new Set(groups.map(g => g.type)).size > 1
                ? new Column<ObjectType, GroupType>({
                        id: 'group.type',
                        allowSorting: false,
                        name: $t('%1LP'),
                        getValue: (registration) => {
                            return registration.group.type;
                        },
                        format: (type) => {
                            return getGroupTypeName(type);
                        },
                        minimumWidth: 100,
                        recommendedWidth: 200,
                        enabled: false,
                    })
                : null,
        ]);
    }

    return allColumns.filter(column => column !== null);
}
