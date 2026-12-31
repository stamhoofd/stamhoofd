import type { LimitedFilteredRequest } from '@stamhoofd/structures';
import { File, Image, SortItemDirection } from '@stamhoofd/structures';
import { describe, expect, test, vi } from 'vitest';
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

    describe('hasChoosableOption', () => {
        function createFetcher(results: Item[], next = false) {
            const requests: LimitedFilteredRequest[] = [];
            const fetcher: ObjectFetcher<Item> = {
                requiredFilter: { deletedAt: null },
                extendSort: list => [...list, { key: 'id', order: SortItemDirection.ASC }],
                fetch: (request) => {
                    requests.push(request);
                    return Promise.resolve({ results, next: next ? request : undefined });
                },
                fetchCount: () => Promise.resolve(results.length),
            };
            return { fetcher, requests };
        }

        test('is false when the user can choose none of the objects', async () => {
            const { fetcher, requests } = createFetcher(items);
            const relationFetcher = new RelationFetcher<Item, string>({
                fetcher,
                getName: item => item.name,
                getValue: item => item.id,
                canChoose: () => false,
                filter: { type: 'membership' },
                sort: [{ key: 'name', order: SortItemDirection.ASC }],
            });

            expect(await relationFetcher.hasChoosableOption()).toBe(false);
            expect(requests).toHaveLength(1);
            expect(requests[0].filter).toEqual({ $and: [{ type: 'membership' }, { deletedAt: null }] });
            expect(requests[0].sort).toEqual([{ key: 'name', order: SortItemDirection.ASC }, { key: 'id', order: SortItemDirection.ASC }]);
        });

        test('is true when the user can choose one of the objects', async () => {
            const { fetcher } = createFetcher(items);
            const relationFetcher = new RelationFetcher<Item, string>({ fetcher, getName: item => item.name, getValue: item => item.id, canChoose: item => item.id === 'welpen' });

            expect(await relationFetcher.hasChoosableOption()).toBe(true);
        });

        test('is true when more pages follow, which can have a choosable object', async () => {
            const { fetcher } = createFetcher(items, true);
            const relationFetcher = new RelationFetcher<Item, string>({ fetcher, getName: item => item.name, getValue: item => item.id, canChoose: () => false });

            expect(await relationFetcher.hasChoosableOption()).toBe(true);
        });

        test('is true without a request when the user can choose every object', async () => {
            const { fetcher, requests } = createFetcher([]);
            const relationFetcher = new RelationFetcher<Item, string>({ fetcher, getName: item => item.name, getValue: item => item.id });

            expect(await relationFetcher.hasChoosableOption()).toBe(true);
            expect(requests).toHaveLength(0);
        });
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

describe('RelationFetcher.getVisual', () => {
    /** A fetcher that returns the items with the ids in the filter, and fails as often as `failures`. */
    function createVisualFetcher({ failures = 0 } = {}) {
        let failed = 0;
        const fetch = vi.fn((request: LimitedFilteredRequest) => {
            if (failed < failures) {
                failed++;
                return Promise.reject(new Error('Server error'));
            }
            const ids = (request.filter as { id: { $in: string[] } }).id.$in;
            return Promise.resolve({ results: ids.map(id => ({ id, name: id, photo: null })) });
        });
        const relationFetcher = new RelationFetcher<Item, string | null>({
            fetcher: { fetch, fetchCount: () => Promise.resolve(0) },
            getName: item => item.name,
            getValue: item => item.id,
            getInitials: item => ({ letters: item.name[0].toUpperCase(), color: '#006622' }),
            valueFilterKey: 'id',
        });
        return { fetch, relationFetcher };
    }

    const requestedIds = (fetch: ReturnType<typeof createVisualFetcher>['fetch']) => fetch.mock.calls.map(([request]) => (request.filter as { id: { $in: string[] } }).id.$in);

    test('loads the values asked for at the same moment in one request, and each value only once', async () => {
        const { fetch, relationFetcher } = createVisualFetcher();

        expect(relationFetcher.getVisual('kapoenen')).toBeNull();
        expect(relationFetcher.getVisual('welpen')).toBeNull();
        expect(relationFetcher.getVisual(null)).toBeNull();
        await vi.waitFor(() => expect(relationFetcher.getVisual('welpen')).toEqual({ initials: { letters: 'W', color: '#006622' } }));

        relationFetcher.getVisual('kapoenen');
        await Promise.resolve();
        expect(requestedIds(fetch)).toEqual([['kapoenen', 'welpen']]);
    });

    test('splits more than 100 values over several requests', async () => {
        const { fetch, relationFetcher } = createVisualFetcher();
        const ids = Array.from({ length: 150 }, (_, i) => `group-${i}`);

        ids.forEach(id => relationFetcher.getVisual(id));
        await vi.waitFor(() => expect(relationFetcher.getVisual('group-149')).not.toBeNull());

        expect(requestedIds(fetch).map(chunk => chunk.length)).toEqual([100, 50]);
        expect(fetch.mock.calls.map(([request]) => request.limit)).toEqual([100, 50]);
    });

    test('asks again for a value whose request failed', async () => {
        const { fetch, relationFetcher } = createVisualFetcher({ failures: 1 });

        relationFetcher.getVisual('kapoenen');
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
        await new Promise(resolve => setTimeout(resolve));

        relationFetcher.getVisual('kapoenen');
        await vi.waitFor(() => expect(relationFetcher.getVisual('kapoenen')).not.toBeNull());
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    test('uses the objects the list already loaded, without a request', async () => {
        const fetch = vi.fn();
        const relationFetcher = new RelationFetcher<Item, string>({
            fetcher: { fetch } as unknown as ObjectFetcher<Item>,
            getName: item => item.name,
            getValue: item => item.id,
            getImage: item => item.photo,
            valueFilterKey: 'id',
            keepObjects: true,
        });
        expect(relationFetcher.getLoadedObject('kapoenen')).toBeNull();

        relationFetcher.resultsToOptions(items);

        expect(relationFetcher.getLoadedObject('kapoenen')).toBe(items[0]);
        expect(relationFetcher.getVisual('kapoenen')).toEqual({ image: photo });
        await Promise.resolve();
        expect(fetch).not.toHaveBeenCalled();
    });

    test('loads nothing without a key to filter on', async () => {
        const fetch = vi.fn();
        const relationFetcher = new RelationFetcher<Item, string>({
            fetcher: { fetch, fetchCount: () => Promise.resolve(0) },
            getName: item => item.name,
            getValue: item => item.id,
            getImage: item => item.photo,
        });

        expect(relationFetcher.getVisual('kapoenen')).toBeNull();
        await new Promise(resolve => setTimeout(resolve));
        expect(fetch).not.toHaveBeenCalled();
    });
});
