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
    test('orders the loaded objects with compare, and adds the shorter name for the list', () => {
        const relationFetcher = new RelationFetcher<Item, string>({
            fetcher: {} as ObjectFetcher<Item>,
            getName: item => `${item.name} (2025-2026)`,
            getListName: item => item.name,
            getValue: item => item.id,
            compare: (a, b) => (a.id === 'welpen' ? 0 : 1) - (b.id === 'welpen' ? 0 : 1),
        });

        expect(relationFetcher.resultsToOptions(items).map(({ name, listName }) => ({ name, listName }))).toEqual([
            { name: 'Welpen (2025-2026)', listName: 'Welpen' },
            { name: 'Kapoenen (2025-2026)', listName: 'Kapoenen' },
        ]);
    });

    test('leaves out the objects the user cannot choose', () => {
        const relationFetcher = new RelationFetcher<Item, string>({
            fetcher: {} as ObjectFetcher<Item>,
            getName: item => item.name,
            getValue: item => item.id,
            canChoose: item => item.id !== 'kapoenen',
        });

        expect(relationFetcher.resultsToOptions(items).map(option => option.value)).toEqual(['welpen']);
    });

    test('adds the image of an object to its option, and no image when the object has none', () => {
        const options = createRelationFetcher().resultsToOptions(items);

        expect(options).toEqual([
            { name: 'Kapoenen', description: 'Groep Kapoenen', value: 'kapoenen', image: photo },
            { name: 'Welpen', description: 'Groep Welpen', value: 'welpen' },
        ]);
    });

    test('adds the initials of an object to its option, next to its image, and none when it has no letters', () => {
        const relationFetcher = new RelationFetcher<Item, string>({
            fetcher: {} as ObjectFetcher<Item>,
            getName: item => item.name,
            getValue: item => item.id,
            getImage: item => item.photo,
            getInitials: item => item.name ? { letters: item.name[0], color: '#662200' } : null,
        });

        expect(relationFetcher.resultsToOptions([...items, { id: 'empty', name: '', photo: null }])).toEqual([
            { name: 'Kapoenen', value: 'kapoenen', image: photo, initials: { letters: 'K', color: '#662200' } },
            { name: 'Welpen', value: 'welpen', initials: { letters: 'W', color: '#662200' } },
            { name: '', value: 'empty' },
        ]);
    });

    test('the built filter does not store the initials of an option', () => {
        const relationFetcher = new RelationFetcher<Item, string>({
            fetcher: {} as ObjectFetcher<Item>,
            getName: item => item.name,
            getValue: item => item.id,
            getInitials: () => ({ letters: 'W', color: '#662200' }),
        });
        const filter = new RelationFilterBuilder({ key: 'groupId', name: 'Leeftijdsgroep', relationFetcher }).create();
        filter.values = relationFetcher.resultsToOptions([items[1]]);

        expect(filter.build()).toEqual({ groupId: { $: '$rel', name: 'Welpen', value: 'welpen' } });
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
