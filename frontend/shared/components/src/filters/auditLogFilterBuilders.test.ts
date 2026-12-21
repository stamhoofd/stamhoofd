import { AuditLogType, Platform } from '@stamhoofd/structures';
import type { AuditLogTypeContext } from '#audit-logs/auditLogTypeCategories.ts';
import { AuditLogTypeCategory, auditLogTypeOrder, getAuditLogTypeCategory, getAuditLogTypeCategoryName } from '#audit-logs/auditLogTypeCategories.ts';
import { describe, expect, test } from 'vitest';
import type { Organization } from '@stamhoofd/structures';
import { getAuditLogUIFilterBuilders, getPlatformAuditLogDefaultFilter } from './filterBuilders';
import { GroupUIFilter, GroupUIFilterBuilder, GroupUIFilterMode } from './GroupUIFilter';
import { addFilterToGroup, removeFilterFromGroup } from './GroupUIFilterEditing';
import { RelationFetcher } from './RelationFetcher';
import { RelationUIFilter } from './RelationUIFilter';
import { getUIFilterPill } from './UIFilterPillData';
import type { MultipleChoiceUIFilter } from './MultipleChoiceUIFilter';
import { MultipleChoiceFilterBuilder } from './MultipleChoiceUIFilter';

const platformWithEventNotifications = Platform.create({});
const platformWithoutEventNotifications = Platform.create({});
platformWithEventNotifications.config.featureFlags.push('event-notifications');
const platformAdmin: AuditLogTypeContext = { isPlatform: true, isOrganizationLog: false, platform: platformWithEventNotifications };

function getBuilders(options: AuditLogTypeContext = platformAdmin, packages = { members: true, webshops: true }) {
    const [root, category, ...categoryBuilders] = getAuditLogUIFilterBuilders({ ...options, packages });
    if (!(root instanceof GroupUIFilterBuilder) || !(category instanceof MultipleChoiceFilterBuilder) || !categoryBuilders.every(b => b instanceof MultipleChoiceFilterBuilder)) {
        throw new Error('Expected a root group with the category filter and one multiple choice filter per category');
    }
    return { root, category, categoryBuilders: categoryBuilders as MultipleChoiceFilterBuilder[] };
}

describe('audit log type filters', () => {
    test('has one filter per category that together contain every known type once in the platform admin', () => {
        const { categoryBuilders } = getBuilders();
        const categories = Object.values(AuditLogTypeCategory).filter(c => c !== AuditLogTypeCategory.Other);
        const knownTypes = Object.values(AuditLogType).filter(t => t !== AuditLogType.Unknown);

        expect(categoryBuilders.map(b => b.name)).toEqual(categories.map(c => getAuditLogTypeCategoryName(c, platformAdmin)));

        const types = categoryBuilders.flatMap(b => b.multipleChoiceOptions.map(o => o.value));
        expect(types).toHaveLength(knownTypes.length);
        expect(new Set(types)).toEqual(new Set(knownTypes));

        for (const [index, category] of categories.entries()) {
            for (const option of categoryBuilders[index].multipleChoiceOptions) {
                expect(getAuditLogTypeCategory(option.value as AuditLogType, platformAdmin)).toBe(category);
            }
        }
    });

    test('combines categories with “or” in one filter, and filters added next to it with “en”', () => {
        const { root, category, categoryBuilders } = getBuilders();
        const [first, second] = category.multipleChoiceOptions;
        const members = categoryBuilders[0];
        const typesOf = (index: number) => categoryBuilders[index].multipleChoiceOptions.map(o => o.value);

        const filter = root.create();
        expect(filter.mode).toBe(GroupUIFilterMode.And);
        expect(category.name).toBe('Categorie');
        expect(category.multipleChoiceOptions.map(o => o.name)).toEqual(categoryBuilders.map(b => b.name));
        expect(root.builderGroups.map(group => group.title)).toEqual([undefined, 'Types per categorie']);
        expect(root.builderGroups[0].builders).toEqual([category]);

        const categoryFilter = category.create();
        categoryFilter.selectedOptions = [first, second];
        addFilterToGroup(filter, categoryFilter);

        const membersFilter = members.create();
        membersFilter.selectedOptions = [members.multipleChoiceOptions[0]];
        addFilterToGroup(filter, membersFilter);

        expect(filter.build()).toEqual({
            $and: [
                { type: { $in: [...typesOf(0), ...typesOf(1)] } },
                { type: { $in: [members.multipleChoiceOptions[0].value] } },
            ],
        });
    });

    test('reads a filter on all types of some categories back as those categories', () => {
        const { root, category, categoryBuilders } = getBuilders();
        const typesOf = (index: number) => categoryBuilders[index].multipleChoiceOptions.map(o => o.value);

        const read = root.fromStoredFilter({ type: { $in: [...typesOf(1), ...typesOf(0)] } }).filters[0];
        expect(read.builder).toBe(category);
        expect((read as MultipleChoiceUIFilter).selectedOptions).toEqual(category.multipleChoiceOptions.slice(0, 2));

        const inverted = root.fromStoredFilter({ $not: { type: { $in: typesOf(2) } } }).filters[0];
        expect(inverted.builder).toBe(category);
        expect(inverted.isInverted).toBe(true);

        // Some types of a category are a filter of that category
        const partial = root.fromStoredFilter({ type: { $in: typesOf(0).slice(0, 1) } }).filters[0];
        expect(partial.builder).toBe(categoryBuilders[0]);
    });

    test('leaves out types that never appear in the log of an organization', () => {
        const typesOf = (options: AuditLogTypeContext) => {
            const { categoryBuilders } = getBuilders(options);
            expect(categoryBuilders.every(b => b.multipleChoiceOptions.length > 0)).toBe(true);
            return {
                categories: categoryBuilders.map(b => b.name),
                types: new Set(categoryBuilders.flatMap(b => b.multipleChoiceOptions.map(o => o.value))),
            };
        };

        const platformOrganization = typesOf({ isPlatform: true, isOrganizationLog: true, platform: platformWithEventNotifications });
        expect(platformOrganization.types.has(AuditLogType.MemberPlatformMembershipAdded)).toBe(true);
        expect(platformOrganization.types.has(AuditLogType.EventNotificationAdded)).toBe(true);
        expect(platformOrganization.types.has(AuditLogType.OrganizationEdited)).toBe(true);
        expect(platformOrganization.types.has(AuditLogType.OrganizationAdded)).toBe(false);
        expect(platformOrganization.types.has(AuditLogType.PlatformSettingsChanged)).toBe(false);
        expect(platformOrganization.categories).not.toContain(getAuditLogTypeCategoryName(AuditLogTypeCategory.Organizations, platformAdmin));

        const organization = typesOf({ isPlatform: false, isOrganizationLog: true, platform: platformWithoutEventNotifications });
        expect(organization.types.has(AuditLogType.MemberPlatformMembershipAdded)).toBe(false);
        expect(organization.types.has(AuditLogType.EventNotificationAdded)).toBe(false);
        expect(organization.types.has(AuditLogType.EventAdded)).toBe(true);
        expect(organization.types.has(AuditLogType.OrganizationEdited)).toBe(true);
        expect(organization.categories).not.toContain(getAuditLogTypeCategoryName(AuditLogTypeCategory.PlatformMemberships, platformAdmin));

        const admin = typesOf({ isPlatform: false, isOrganizationLog: false, platform: platformWithoutEventNotifications });
        expect(admin.types.has(AuditLogType.OrganizationAdded)).toBe(true);
        expect(admin.types.has(AuditLogType.PlatformSettingsChanged)).toBe(false);
    });

    test('lists new, changed and deleted objects in that order', () => {
        expect(new Set(auditLogTypeOrder)).toEqual(new Set(Object.values(AuditLogType)));
        expect(auditLogTypeOrder).toHaveLength(Object.values(AuditLogType).length);

        const { categoryBuilders } = getBuilders();
        const typesOf = (category: AuditLogTypeCategory) => categoryBuilders
            .find(b => b.name === getAuditLogTypeCategoryName(category, platformAdmin))!
            .multipleChoiceOptions.map(o => o.value);

        expect(typesOf(AuditLogTypeCategory.Members)).toEqual([AuditLogType.MemberAdded, AuditLogType.MemberEdited, AuditLogType.MemberDeleted]);
        expect(typesOf(AuditLogTypeCategory.Webshops)).toEqual([
            AuditLogType.WebshopAdded,
            AuditLogType.WebshopEdited,
            AuditLogType.WebshopDeleted,
            AuditLogType.OrderAdded,
            AuditLogType.OrderEdited,
            AuditLogType.OrderDeleted,
        ]);
        expect(typesOf(AuditLogTypeCategory.Emails).slice(5, 10)).toEqual([
            AuditLogType.EmailAddressHardBounced,
            AuditLogType.EmailAddressSoftBounced,
            AuditLogType.EmailAddressMarkedAsSpam,
            AuditLogType.EmailAddressFraudComplaint,
            AuditLogType.EmailAddressUnsubscribed,
        ]);
    });

    test('names and groups changes to organizations depending on where the log is shown', () => {
        const optionsOf = (context: AuditLogTypeContext, category: AuditLogTypeCategory) => {
            const builder = getBuilders(context).categoryBuilders.find(b => b.name === getAuditLogTypeCategoryName(category, context));
            return builder?.multipleChoiceOptions.map(o => ({ type: o.value, name: o.name })) ?? [];
        };

        expect(optionsOf(platformAdmin, AuditLogTypeCategory.Organizations)).toEqual([
            { type: AuditLogType.OrganizationAdded, name: 'Nieuwe lokale groepen' },
            { type: AuditLogType.OrganizationEdited, name: 'Wijzigingen aan lokale groepen' },
            { type: AuditLogType.OrganizationDeleted, name: 'Verwijderde lokale groepen' },
        ]);

        const organizationLog: AuditLogTypeContext = { isPlatform: false, isOrganizationLog: true, platform: platformWithoutEventNotifications };
        expect(optionsOf(organizationLog, AuditLogTypeCategory.Organizations)).toEqual([]);
        expect(optionsOf(organizationLog, AuditLogTypeCategory.Settings)[0]).toEqual({ type: AuditLogType.OrganizationEdited, name: 'Wijzigingen aan deze lokale groep' });

        expect(getAuditLogTypeCategoryName(AuditLogTypeCategory.Events, platformAdmin)).toBe('Activiteiten en kampmeldingen');
        expect(getAuditLogTypeCategoryName(AuditLogTypeCategory.Events, organizationLog)).toBe('Activiteiten');
    });

    test('leaves out types of packages that the organization does not use', () => {
        const organizationLog: AuditLogTypeContext = { isPlatform: false, isOrganizationLog: true, platform: platformWithoutEventNotifications };
        const filtersFor = (packages: { members: boolean; webshops: boolean }) => {
            const { categoryBuilders } = getBuilders(organizationLog, packages);
            return {
                categories: categoryBuilders.map(b => b.name),
                types: new Set(categoryBuilders.flatMap(b => b.multipleChoiceOptions.map(o => o.value))),
            };
        };
        const name = (category: AuditLogTypeCategory) => getAuditLogTypeCategoryName(category, organizationLog);

        const webshopsOnly = filtersFor({ members: false, webshops: true });
        expect(webshopsOnly.categories).toEqual([
            name(AuditLogTypeCategory.Webshops),
            name(AuditLogTypeCategory.Payments),
            name(AuditLogTypeCategory.Emails),
            name(AuditLogTypeCategory.Users),
            name(AuditLogTypeCategory.Settings),
        ]);
        expect(webshopsOnly.types.has(AuditLogType.RegistrationPeriodAdded)).toBe(false);
        expect(webshopsOnly.types.has(AuditLogType.MemberSecurityCodeUsed)).toBe(false);
        expect(webshopsOnly.types.has(AuditLogType.MemberSecurityCodeFailed)).toBe(false);
        expect(webshopsOnly.types.has(AuditLogType.UserTwoFactorMethodAdded)).toBe(true);
        expect(webshopsOnly.types.has(AuditLogType.StripeAccountAdded)).toBe(true);
        expect(webshopsOnly.types.has(AuditLogType.OrganizationEdited)).toBe(true);

        const membersOnly = filtersFor({ members: true, webshops: false });
        expect(membersOnly.categories).not.toContain(name(AuditLogTypeCategory.Webshops));
        expect(membersOnly.categories).toContain(name(AuditLogTypeCategory.Members));
        expect(membersOnly.types.has(AuditLogType.RegistrationPeriodAdded)).toBe(true);
        expect(membersOnly.types.has(AuditLogType.MemberSecurityCodeUsed)).toBe(true);
        expect(membersOnly.types.has(AuditLogType.MemberSecurityCodeFailed)).toBe(true);
    });

    test('leaves out event notifications when the platform does not have them enabled', () => {
        for (const isOrganizationLog of [true, false]) {
            const context: AuditLogTypeContext = { isPlatform: true, isOrganizationLog, platform: platformWithoutEventNotifications };
            const types = new Set(getBuilders(context).categoryBuilders.flatMap(b => b.multipleChoiceOptions.map(o => o.value)));

            expect(types.has(AuditLogType.EventNotificationAdded)).toBe(false);
            expect(types.has(AuditLogType.EventNotificationEdited)).toBe(false);
            expect(types.has(AuditLogType.EventNotificationDeleted)).toBe(false);
            expect(types.has(AuditLogType.EventAdded)).toBe(true);
            expect(getAuditLogTypeCategoryName(AuditLogTypeCategory.Events, context)).toBe('Activiteiten');
        }
    });
});

describe('audit log filter on organization', () => {
    const organizationsRelationFetcher = new RelationFetcher<Organization, string | null>({
        fetcher: { fetch: () => Promise.resolve({ results: [] }), fetchCount: () => Promise.resolve(0) },
        getName: organization => organization.name,
        getValue: organization => organization.id,
    });
    const packages = { members: true, webshops: true };

    function getRoot(context: AuditLogTypeContext) {
        const [root] = getAuditLogUIFilterBuilders({ ...context, packages, organizationsRelationFetcher: context.isOrganizationLog ? undefined : organizationsRelationFetcher });
        if (!(root instanceof GroupUIFilterBuilder)) {
            throw new Error('Expected a root group');
        }
        return root;
    }

    test('the admin panel starts with a pill on the logs of the platform, which can be removed to show all organizations', () => {
        const root = getRoot(platformAdmin);
        expect(root.builderGroups[0].builders.map(b => b.name)).toEqual(['Categorie', $t('%1PI')]);

        const filter = root.fromFilter(getPlatformAuditLogDefaultFilter());
        if (!(filter instanceof GroupUIFilter)) {
            throw new Error('Expected a root group filter');
        }
        expect(filter.filters).toHaveLength(1);
        const organizationFilter = filter.filters[0];
        expect(organizationFilter).toBeInstanceOf(RelationUIFilter);
        expect(organizationFilter.builder.name).toBe($t('%1PI'));
        expect((organizationFilter as RelationUIFilter<string | null>).values).toEqual([{ name: 'Platform', value: null }]);
        expect(getUIFilterPill(organizationFilter)).toMatchObject({ name: $t('%1PI'), value: 'Platform' });
        expect(filter.build()).toEqual({ organizationId: { $: '$rel', name: 'Platform', value: null } });

        removeFilterFromGroup(filter, organizationFilter);
        expect(filter.filters).toHaveLength(0);
        expect(filter.build()).toBeNull();
    });

    test('offers the logs of the platform as a value next to the organizations it searches on the server', () => {
        const organizationFilter = getRoot(platformAdmin).builderGroups[0].builders[1].create();
        expect(organizationFilter).toBeInstanceOf(RelationUIFilter);
        expect((organizationFilter as RelationUIFilter<string | null>).relationFetcher).toBe(organizationsRelationFetcher);
        expect((organizationFilter as RelationUIFilter<string | null>).defaultOptions).toMatchObject([{ name: 'Platform', value: null }]);
    });

    test('has no filter on organization in the log of an organization', () => {
        const root = getRoot({ isPlatform: true, isOrganizationLog: true, platform: platformWithEventNotifications });
        expect(root.builderGroups[0].builders.map(b => b.name)).toEqual(['Categorie']);
    });
});

describe('audit log type search', () => {
    test('the separate types can be found in the search of all filters, the categories only as a filter', () => {
        const { category, categoryBuilders } = getBuilders();
        expect(categoryBuilders.every(b => b.searchOptions)).toBe(true);
        expect(category.searchOptions).toBe(false);
    });
});
