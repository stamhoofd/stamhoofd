import { getPackageIcon, packageTypeOrder } from '#packages/packageIcon.ts';
import type { ListRow } from '#tables/classes/ListRow';
import { getOrganizationInitials } from '#thumbnails/thumbnailInitials';
import type { Organization } from '@stamhoofd/structures';
import { STPackageTypeHelper } from '@stamhoofd/structures';

const defaults = ['city', 'type', 'activePackages', 'status', 'setupSteps'];

export const organizationListRow: ListRow<Organization> = {
    getTitle: organization => organization.name,
    titleFields: ['name'],
    thumbnail: {
        get(organization) {
            const initials = getOrganizationInitials(organization);
            return { src: organization.meta.squareLogo?.getPathForSize(36, 36), initials: initials?.letters, color: initials?.color, icon: 'group' };
        },
    },
    isDefaultField: column => defaults.includes(column.id) || (column.id === 'uriPadded' && STAMHOOFD.userMode === 'platform'),
    getContent(organization, fields) {
        // On a platform this is the number of the organization
        const isPlatform = STAMHOOFD.userMode === 'platform';
        const uri = fields.text('uriPadded');
        const { completed, total } = organization.period.setupSteps.getProgress();
        return {
            suffix: isPlatform ? uri : '',
            titleIcons: fields.has('activePackages')
                ? packageTypeOrder.filter(type => organization.meta.packages.isActive(type)).map(type => ({ icon: getPackageIcon(type), label: STPackageTypeHelper.getName(type) }))
                : [],
            facts: [
                isPlatform ? '' : uri,
                [fields.text('city'), fields.text('country')].filter(Boolean).join(', '),
                fields.text('type'),
                fields.has('setupSteps') && completed < total ? $t('{completed} van {total} stappen', { completed: completed.toString(), total: total.toString() }) : '',
            ],
            pills: fields.has('status') && !organization.active ? [{ label: $t('%7G'), icon: 'canceled', variant: 'error' }] : [],
        };
    },
};
