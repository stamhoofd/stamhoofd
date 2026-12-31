import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import type { Event, Organization } from '@stamhoofd/structures';
import { EventMeta, getEventTypeDefaults, Version } from '@stamhoofd/structures';
import type { EventTypeDefaults } from '@stamhoofd/structures/attendance/EventTypeSettings.js';
import type { MaybeRef, Ref } from 'vue';
import { ref, unref, watch } from 'vue';

type DefaultValues = Pick<EventTypeDefaults, 'attendanceEnabled' | 'attendanceByMembers' | 'attendanceDaysBefore' | 'visible' | 'location'> & Pick<EventMeta, 'showAttendances'>;

function isSameLocation(a: DefaultValues['location'], b: DefaultValues['location']) {
    const [encodedA, encodedB] = [a, b].map(location => JSON.stringify(location?.encode({ version: Version }) ?? null));
    return encodedA === encodedB;
}

function isSameEvent(a: Event, b: Event) {
    const [encodedA, encodedB] = [a, b].map(event => JSON.stringify(event.encode({ version: Version })));
    return encodedA === encodedB;
}

/**
 * Fills in the defaults of the type and the organization in a new event, again every time those change. A value that differs from
 * what we filled in was changed by the user, so it stays.
 */
export function useFillEventTypeDefaults({ event, organization, hasAttendance, hasEventTypes, addPatch }: {
    event: Ref<Event>;
    /** The organization of the event. Null while it is loading and for national events. */
    organization: Ref<Organization | null>;
    /** Without attendance or types of events, we don't fill in the values that belong to it. */
    hasAttendance: MaybeRef<boolean>;
    hasEventTypes: MaybeRef<boolean>;
    addPatch: (patch: AutoEncoderPatchType<Event> | { meta: AutoEncoderPatchType<EventMeta> }) => void;
}) {
    const { attendanceEnabled, attendanceByMembers, attendanceDaysBefore, showAttendances, visible, location } = event.value.meta;
    const initial: DefaultValues = { attendanceEnabled, attendanceByMembers, attendanceDaysBefore, showAttendances, visible, location };
    const filled: DefaultValues = { ...initial };
    let hasFilled = false;
    /** How many times we changed the location */
    const locationFillCount = ref(0);

    watch([() => event.value.typeId, () => event.value.organizationId, () => organization.value?.id, () => unref(hasAttendance), () => unref(hasEventTypes)], () => {
        if (event.value.organizationId !== null && !organization.value) {
            return;
        }
        if (!unref(hasAttendance) && !unref(hasEventTypes) && !hasFilled) {
            return;
        }
        hasFilled = true;

        const { meta, typeId, organizationId } = event.value;
        const eventOrganization = organizationId === null ? null : organization.value;
        const typeDefaults = getEventTypeDefaults(typeId, eventOrganization);
        // Not what we filled in before: another organization can have less features
        const defaults: DefaultValues = { ...initial };

        if (unref(hasEventTypes)) {
            defaults.visible = typeDefaults.visible;
            defaults.location = typeDefaults.location;
        }

        if (unref(hasEventTypes) && unref(hasAttendance)) {
            defaults.attendanceEnabled = typeDefaults.attendanceEnabled;
            defaults.attendanceByMembers = typeDefaults.attendanceByMembers;
            defaults.attendanceDaysBefore = typeDefaults.attendanceDaysBefore;
        }

        if (unref(hasAttendance)) {
            defaults.showAttendances = eventOrganization?.meta.showAttendances ?? true;
        }

        const patch = EventMeta.patch({});

        if (meta.attendanceDaysBefore === filled.attendanceDaysBefore) {
            patch.attendanceDaysBefore = defaults.attendanceDaysBefore;
            filled.attendanceDaysBefore = defaults.attendanceDaysBefore;
        }

        for (const key of ['attendanceEnabled', 'attendanceByMembers', 'showAttendances', 'visible'] as const) {
            if (meta[key] === filled[key]) {
                patch[key] = defaults[key];
                filled[key] = defaults[key];
            }
        }

        if (isSameLocation(meta.location, filled.location) && !isSameLocation(meta.location, defaults.location)) {
            patch.location = defaults.location?.clone() ?? null;
            filled.location = defaults.location;
            locationFillCount.value++;
        }

        addPatch({ meta: patch });
    }, { immediate: true });

    /** Whether the event only differs from the original in its type and what we filled in. */
    function isUntouched(original: Event) {
        if (!unref(hasAttendance) && !unref(hasEventTypes)) {
            return false;
        }
        const untouched = original.patch({ typeId: event.value.typeId, meta: EventMeta.patch({ ...filled }) });
        return isSameEvent(untouched, event.value);
    }

    return { locationFillCount, isUntouched };
}
