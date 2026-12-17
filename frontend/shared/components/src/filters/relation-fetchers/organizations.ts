import { SortItemDirection } from '@stamhoofd/structures';
import { useOrganizationsObjectFetcher } from '#fetchers/useOrganizationsObjectFetcher.ts';
import { RelationFetcher } from '../RelationFetcher';

export function useOrganizationsRelationFetcher() {
    const fetcher = useOrganizationsObjectFetcher();

    return new RelationFetcher({
        fetcher,
        getName: organization => organization.name,
        getValue: organization => organization.id,
        getImage: organization => organization.meta.squareLogo,
        sort: [{ key: 'name', order: SortItemDirection.ASC }],
    });
}
