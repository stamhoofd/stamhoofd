import { ObjectData } from '@stamhoofd/common-encoding';

import { DefaultAgeGroup } from './DefaultAgeGroup.js';
import { File } from './files/File.js';
import { Image } from './files/Image.js';
import { ReleasedVersion, Version } from './Version.js';

function createLogo() {
    return Image.create({
        source: new File({
            id: 'logo',
            server: 'https://files.example.com',
            path: 'images/logo.png',
            size: 100,
        }),
    });
}

describe('DefaultAgeGroup logo', () => {
    test('is kept when encoding and decoding at the current version', () => {
        const group = DefaultAgeGroup.create({ names: ['Kapoenen'], logo: createLogo() });

        const encoded = JSON.parse(JSON.stringify(group.encode({ version: Version })));
        const decoded = new ObjectData(encoded, { version: Version }).decode(DefaultAgeGroup);

        expect(decoded.logo?.id).toBe(group.logo!.id);
        expect(decoded.logo?.source.path).toBe('images/logo.png');
    });

    test('is left out for older versions, and is null when decoding them', () => {
        const group = DefaultAgeGroup.create({ names: ['Kapoenen'], logo: createLogo() });

        const encoded = JSON.parse(JSON.stringify(group.encode({ version: ReleasedVersion })));
        expect(encoded).not.toHaveProperty('logo');

        const decoded = new ObjectData(encoded, { version: ReleasedVersion }).decode(
            DefaultAgeGroup,
        );
        expect(decoded.names).toEqual(['Kapoenen']);
        expect(decoded.logo).toBeNull();
    });

    test('is null by default', () => {
        expect(DefaultAgeGroup.create({}).logo).toBeNull();
    });
});
