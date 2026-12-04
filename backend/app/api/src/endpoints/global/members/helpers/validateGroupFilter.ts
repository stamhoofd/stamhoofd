import { logs, SeverityNumber } from '@opentelemetry/api';
import { SimpleError } from '@stamhoofd/common-errors';
import type { StamhoofdFilter, WrapperFilter } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { FilterWrapperMarker, unwrapFilterRecursively } from '@stamhoofd/structures';
import { Context } from '../../../../helpers/Context.js';
import { StamhoofdFilterAccessHelper } from '../../../../helpers/StamhoofdFilterAccessHelper.js';

const logger = logs.getLogger('@stamhoofd/backend');

export async function validateGroupFilter({
    filter,
    permissionLevel,
    key,
}: {
    filter: StamhoofdFilter;
    permissionLevel: PermissionLevel;
    key: string | null;
}): Promise<boolean> {
    // Require presence of a filter
    const requiredFilter: WrapperFilter = key
        ? {
              [key]: {
                  $elemMatch: {
                      groupId: FilterWrapperMarker,
                  },
              },
          }
        : {
              groupId: FilterWrapperMarker,
          };

    const unwrapped = unwrapFilterRecursively(filter, requiredFilter);
    if (!unwrapped.match) {
        return false;
    }

    if (unwrapped.markerValue === undefined) {
        throw new SimpleError({
            code: 'invalid_field',
            field: 'filter',
            message: 'Filtering on an undefined list of groups is not supported',
        });
    }

    const groupIds = StamhoofdFilterAccessHelper.getGroupIdsFromFilter(unwrapped.markerValue);
    const groups = await Context.auth.getGroups(groupIds as string[]);

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Fetching members to validate group filter',
    });

    for (const group of groups) {
        if (!(await Context.auth.canAccessGroup(group, permissionLevel))) {
            if (
                permissionLevel !== PermissionLevel.Read ||
                !group.settings.implicitlyAllowViewRegistrations
            ) {
                throw Context.auth.error({
                    message: 'You do not have access to this group',
                    human: $t('%15f', { groupName: group.settings.name }),
                });
            } else {
                // Return false so we add additional scope filters (only view overlap)
                return false;
            }
        }
    }

    return true;
}
