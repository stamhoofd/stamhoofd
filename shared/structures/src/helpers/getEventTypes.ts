import { EventTypeDefaults } from '../attendance/EventTypeSettings.js';
import type { Organization } from '../Organization.js';
import type { Platform } from '../Platform.js';
import { PlatformEventType } from '../Platform.js';

/**
 * The event types an event can have. In a platform, an organization adds its own types to the ones of the platform and
 * can give those another icon.
 */
export function getEventTypes({
    platform,
    organization,
}: {
    platform: Platform;
    organization: Organization | null;
}): PlatformEventType[] {
    const types =
        STAMHOOFD.userMode === 'platform'
            ? platform.config.eventTypes.map((type) => {
                  const settings = organization?.meta.platformEventTypes.find(
                      (t) => t.id === type.id,
                  );
                  if (!settings || (settings.icon === null && settings.color === null)) {
                      return type;
                  }
                  return PlatformEventType.create({
                      ...type,
                      icon: settings.icon ?? type.icon,
                      color: settings.color ?? type.color,
                  });
              })
            : [];

    if (organization) {
        types.push(
            ...organization.meta.eventTypes.map(({ id, name, description, icon, color }) =>
                PlatformEventType.create({ id, name, description, icon, color }),
            ),
        );
    }

    return types;
}

/**
 * What to fill in for a new event of this type
 */
export function getEventTypeDefaults(
    typeId: string,
    organization: Organization | null,
): EventTypeDefaults {
    return (
        organization?.meta.eventTypes.find((t) => t.id === typeId)?.defaults ??
        organization?.meta.platformEventTypes.find((t) => t.id === typeId)?.defaults ??
        EventTypeDefaults.create({})
    );
}
