import { File, Image } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import { RelationFetcher } from './RelationFetcher';
import { RelationFilterBuilder } from './RelationUIFilter';

type Item = { id: string; name: string; photo: Image | null };

const photo = Image.create({
    source: new File({ id: 'photo', server: 'https://files.example.com', path: 'photo.jpg', size: 1000 }),
});

const items: Item[] = [
    { id: 'kapoenen', name: 'Kapoenen', photo },
    { id: 'welpen', name: 'Welpen', photo: null },
];

function createRelationFetcher() {
    return new RelationFetcher<Item, string>({
        fetcher: {} as ObjectFetcher<Item>,
        getName: item => item.name,
        getValue: item => item.id,
        getDescription: item => `Groep ${item.name}`,
        getImage: item => item.photo,
    });
}

describe('RelationFetcher', () => {
    test('adds the image of an object to its option, and no image when the object has none', () => {
        const options = createRelationFetcher().resultsToOptions(items);

        expect(options).toEqual([
            { name: 'Kapoenen', description: 'Groep Kapoenen', value: 'kapoenen', image: photo },
            { name: 'Welpen', description: 'Groep Welpen', value: 'welpen' },
        ]);
    });

    test('adds the count of an object to its option, only when the object has one', () => {
        const relationFetcher = new RelationFetcher<Item & { count: number | null }, string>({
            fetcher: {} as ObjectFetcher<Item & { count: number | null }>,
            getName: item => item.name,
            getValue: item => item.id,
            getCount: item => item.count,
        });

        expect(relationFetcher.resultsToOptions([{ ...items[0], count: 24 }, { ...items[1], count: null }])).toEqual([
            { name: 'Kapoenen', value: 'kapoenen', count: 24 },
            { name: 'Welpen', value: 'welpen' },
        ]);
    });

    test('the built filter only stores the name and value of an option', () => {
        const relationFetcher = createRelationFetcher();
        const builder = new RelationFilterBuilder({ key: 'groupId', name: 'Leeftijdsgroep', relationFetcher });
        const filter = builder.create();
        filter.values = relationFetcher.resultsToOptions(items);

        expect(filter.build()).toEqual({
            groupId: {
                $in: [
                    { $: '$rel', name: 'Kapoenen', value: 'kapoenen' },
                    { $: '$rel', name: 'Welpen', value: 'welpen' },
                ],
            },
        });
    });
});
