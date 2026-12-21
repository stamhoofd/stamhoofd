import { ObjectData } from '@stamhoofd/common-encoding';

import { DefaultAgeGroup } from './DefaultAgeGroup.js';
import { File } from './files/File.js';
import { Image } from './files/Image.js';
import { Version } from './Version.js';

// Read from the field itself: the release rewrites `...NextVersion` into a fixed version and bumps ReleasedVersion
function getVersionBeforeSquarePhoto() {
    const field = DefaultAgeGroup.fields.find((f) => f.property === 'squarePhoto');
    if (!field) {
        throw new Error('DefaultAgeGroup has no squarePhoto field');
    }
    return field.version - 1;
}

function createSquarePhoto() {
    return Image.create({
        source: new File({
            id: 'photo',
            server: 'https://files.example.com',
            path: 'images/kapoenen.png',
            size: 100,
        }),
    });
}

describe('DefaultAgeGroup squarePhoto', () => {
    test('is kept when encoding and decoding at the current version', () => {
        const group = DefaultAgeGroup.create({
            names: ['Kapoenen'],
            squarePhoto: createSquarePhoto(),
        });

        const encoded = JSON.parse(JSON.stringify(group.encode({ version: Version })));
        const decoded = new ObjectData(encoded, { version: Version }).decode(DefaultAgeGroup);

        expect(decoded.squarePhoto?.id).toBe(group.squarePhoto!.id);
        expect(decoded.squarePhoto?.source.path).toBe('images/kapoenen.png');
    });

    test('is left out for older versions, and is null when decoding them', () => {
        const group = DefaultAgeGroup.create({
            names: ['Kapoenen'],
            squarePhoto: createSquarePhoto(),
        });

        const oldVersion = getVersionBeforeSquarePhoto();

        const encoded = JSON.parse(JSON.stringify(group.encode({ version: oldVersion })));
        expect(encoded).not.toHaveProperty('squarePhoto');

        const decoded = new ObjectData(encoded, { version: oldVersion }).decode(DefaultAgeGroup);
        expect(decoded.names).toEqual(['Kapoenen']);
        expect(decoded.squarePhoto).toBeNull();
    });

    test('is null by default', () => {
        expect(DefaultAgeGroup.create({}).squarePhoto).toBeNull();
    });
});
