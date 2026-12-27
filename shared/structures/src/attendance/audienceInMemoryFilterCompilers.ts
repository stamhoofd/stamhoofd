import type { InMemoryFilterDefinitions } from '../filters/InMemoryFilter.js';
import {
    baseInMemoryFilterCompilers,
    createInMemoryFilterCompiler,
} from '../filters/InMemoryFilter.js';

/**
 * What getEventAudienceFilter needs to know about a member. Only pass registrations that are not pending.
 */
export type AudienceMember = {
    birthYear: number | null;
    registrations: {
        organizationId: string;
        periodId: string;
        groupId: string;
        registeredAt: Date;
        deactivatedAt: Date | null;
        group: { type: string; defaultAgeGroupId: string | null };
    }[];
};

/** Runs getEventAudienceFilter on an AudienceMember. */
export const audienceInMemoryFilterCompilers: InMemoryFilterDefinitions = new Map([
    ...baseInMemoryFilterCompilers,
    ['birthYear', createInMemoryFilterCompiler('birthYear')],
    [
        'registrations',
        createInMemoryFilterCompiler(
            'registrations',
            new Map([
                ...baseInMemoryFilterCompilers,
                ['organizationId', createInMemoryFilterCompiler('organizationId')],
                ['periodId', createInMemoryFilterCompiler('periodId')],
                ['groupId', createInMemoryFilterCompiler('groupId')],
                ['registeredAt', createInMemoryFilterCompiler('registeredAt')],
                ['deactivatedAt', createInMemoryFilterCompiler('deactivatedAt')],
                [
                    'group',
                    createInMemoryFilterCompiler(
                        'group',
                        new Map([
                            ...baseInMemoryFilterCompilers,
                            ['type', createInMemoryFilterCompiler('type')],
                            [
                                'defaultAgeGroupId',
                                createInMemoryFilterCompiler('defaultAgeGroupId'),
                            ],
                        ]),
                    ),
                ],
            ]),
        ),
    ],
]);
