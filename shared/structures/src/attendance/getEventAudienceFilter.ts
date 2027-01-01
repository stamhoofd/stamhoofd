import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilter';
import { Formatter } from '@stamhoofd/utility';
import type { Event } from '../Event.js';
import { GroupType } from '../GroupType.js';

type EventForAudience = Pick<Event, 'id' | 'startDate' | 'endDate'> & {
    organizationId: string;
    meta: Pick<Event['meta'], 'groups' | 'defaultAgeGroupIds' | 'minAge' | 'maxAge'>;
};

/**
 * Matches the members an event is meant for: registered during the event in one of its groups, or in any group in the
 * period of the event when it has no groups. Someone who registers or leaves afterwards doesn't change a past event.
 *
 * This is the only place that decides it. It is used for the attendance list, for the recipients of the invitation, and
 * for what members can answer and see.
 *
 * @param periodId the period that contains the start date of the event
 */
export function getEventAudienceFilter(event: EventForAudience, periodId: string): StamhoofdFilter {
    const filters: StamhoofdFilter[] = [
        {
            registrations: {
                $elemMatch: {
                    organizationId: event.organizationId,
                    registeredAt: { $lte: event.endDate },
                    ...getStillRegisteredFilter(event),
                    ...(event.meta.groups
                        ? { groupId: { $in: event.meta.groups.map((g) => g.id) } }
                        : { periodId }),
                    group: {
                        type: GroupType.Membership,
                        ...(event.meta.defaultAgeGroupIds
                            ? { defaultAgeGroupId: { $in: event.meta.defaultAgeGroupIds } }
                            : {}),
                    },
                },
            },
        },
    ];

    // The same rule as for registrations: the age a member gets in the year of the event, and a member without a birth
    // date is allowed
    const year = Formatter.year(event.startDate);
    if (event.meta.minAge) {
        filters.push({
            $or: [{ birthYear: null }, { birthYear: { $lte: year - event.meta.minAge } }],
        });
    }
    if (event.meta.maxAge) {
        filters.push({
            $or: [{ birthYear: null }, { birthYear: { $gte: year - event.meta.maxAge } }],
        });
    }

    return filters.length === 1 ? filters[0] : { $and: filters };
}

/** Not who left or unsubscribed before the event started */
function getStillRegisteredFilter(event: Pick<Event, 'startDate'>) {
    return { $or: [{ deactivatedAt: null }, { deactivatedAt: { $gt: event.startDate } }] };
}

/**
 * Matches the members in the attendance list of an event: who it is meant for, who registered for the event itself, and
 * who has a recorded result. An event for non-members can't list everyone it is meant for, so there we add who answered.
 */
export function getEventAttendanceListFilter(
    event: EventForAudience & {
        groupId: string | null;
        meta: Pick<Event['meta'], 'allowNonMembers'>;
    },
    periodId: string,
): StamhoofdFilter {
    const filters: StamhoofdFilter[] = [
        getEventAudienceFilter(event, periodId),
        {
            attendances: {
                $elemMatch: {
                    eventId: event.id,
                    // The row of someone without a result or answer stays, but tells nothing
                    ...(event.meta.allowNonMembers
                        ? { $or: [{ result: { $neq: null } }, { answer: { $neq: null } }] }
                        : { result: { $neq: null } }),
                },
            },
        },
    ];
    if (event.groupId) {
        filters.push({
            registrations: {
                $elemMatch: { groupId: event.groupId, ...getStillRegisteredFilter(event) },
            },
        });
    }
    return { $or: filters };
}
