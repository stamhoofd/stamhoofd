import { Group, GroupSettings, Organization, OrganizationMetaData, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { ColorHelper } from '../ColorHelper';
import { getGroupInitials, getOrganizationInitials } from './thumbnailInitials';

describe('thumbnailInitials', () => {
    test('a group gets the first letters of two words of its name and a color from its id, like GroupAvatar', () => {
        const group = Group.create({ id: 'group-1', settings: GroupSettings.create({ name: new TranslatedString('Jong Givers en Gidsen') }) });

        expect(getGroupInitials(group)).toEqual({ letters: 'JG', color: ColorHelper.getColorForId('group-1') });
    });

    test('an organization gets the first letters of three words of its name and its own color, like OrganizationAvatar', () => {
        const organization = Organization.create({ name: 'Scouts Sint-Jan Hasselt', meta: OrganizationMetaData.create({ color: '#d6336c' }) });

        expect(getOrganizationInitials(organization)).toEqual({ letters: 'SSJ', color: '#d6336c' });
        organization.meta.color = null;
        expect(getOrganizationInitials(organization)?.color).toBeNull();
    });

    test('a name without letters gets no initials', () => {
        const group = Group.create({ id: 'group-1', settings: GroupSettings.create({ name: new TranslatedString('🏕️ !') }) });

        expect(getGroupInitials(group)).toBeNull();
        expect(getOrganizationInitials(Organization.create({ name: '🏕️' }))).toBeNull();
    });
});
