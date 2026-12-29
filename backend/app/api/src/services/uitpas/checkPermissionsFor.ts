import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { UitpasClientCredentialsStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { uitpasRequestTimeout } from './uitpasRequests.js';

const logger = logs.getLogger('@stamhoofd/backend');

type PermissionsResponse = Array<{
    organizer: {
        id: string;
        name: string;
    };
    permissions: Array<string>;
}>;

function assertIsPermissionsResponse(json: unknown): asserts json is PermissionsResponse {
    if (!Array.isArray(json)) {
        void reportException({
            error: new Error('UiTPAS returned invalid permissions'),
            boundary: 'backend.uitpas.invalid_permissions',
            logger,
            body: 'Invalid PermissionsResponse',
        });
        throw new SimpleError({
            code: 'invalid_permissions_response',
            message: 'Invalid response format for permissions',
            human: $t('%1BL'),
        });
    }

    for (const item of json) {
        if (
            typeof item !== 'object' ||
            item === null ||
            !('organizer' in item) ||
            typeof (item as any).organizer !== 'object' ||
            (item as any).organizer === null ||
            typeof (item as any).organizer.id !== 'string' ||
            typeof (item as any).organizer.name !== 'string' ||
            !('permissions' in item) ||
            !Array.isArray((item as any).permissions) ||
            !(item as any).permissions.every((perm: unknown) => typeof perm === 'string')
        ) {
            void reportException({
                error: new Error('UiTPAS returned invalid permissions'),
                boundary: 'backend.uitpas.invalid_permissions',
                logger,
                body: 'Invalid PermissionsResponse',
            });
            throw new SimpleError({
                code: 'invalid_permissions_response',
                message: 'Invalid response format for permissions',
                human: $t('%1BL'),
            });
        }
    }
}

export async function checkPermissionsFor(
    access_token: string,
    organizationId: string | null,
    uitpasOrganizerId: string,
) {
    const url = `${STAMHOOFD.UITPAS_API_URL}/permissions`;
    const myHeaders = new Headers();
    myHeaders.append('Authorization', 'Bearer ' + access_token);
    myHeaders.append('Accept', 'application/json');
    const response = await fetch(url, {
        method: 'GET',
        headers: myHeaders,
        signal: AbortSignal.timeout(uitpasRequestTimeout),
    }).catch(() => {
        // Handle network errors
        throw new SimpleError({
            code: 'uitpas_unreachable_checking_permissions',
            message: 'Network issue when checking UiTPAS permissions',
            human: $t('%1BP'),
        });
    });
    if (!response.ok) {
        if (response.status >= 500) {
            void reportException({
                error: new Error('UiTPAS permission check returned a server error'),
                boundary: 'backend.uitpas.check_permissions',
                logger,
                body: 'UiTPAS permission check failed',
            });
        } else {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'UiTPAS permission check failed',
            });
        }
        throw new SimpleError({
            code: 'unsuccessful_response_checking_permissions',
            message: 'Unsuccesful response when checking UiTPAS permissions',
            human: $t('%18C'),
        });
    }
    const json = await response.json().catch(() => {
        // Handle JSON parsing errors
        throw new SimpleError({
            code: 'invalid_json_checking_permissions',
            message: 'Invalid json when checking UiTPAS permissions',
            human: $t('%18A'),
        });
    });
    assertIsPermissionsResponse(json);
    const neededPermissions = [
        {
            permission: 'PASSES_READ',
            human: $t('%a5X'),
        },
    ];
    if (organizationId) {
        neededPermissions.push(
            ...[
                {
                    permission: 'TARIFFS_READ',
                    human: $t('%a6K'),
                },
                {
                    permission: 'TICKETSALES_REGISTER',
                    human: $t('%a2c'),
                },
                {
                    permission: 'TICKETSALES_SEARCH',
                    human: $t('%a7c'),
                },
            ],
        );
    }
    const item = json.find((item) => item.organizer.id === uitpasOrganizerId);
    if (!item) {
        const organizers = Formatter.joinLast(
            json.map((i) => i.organizer.name),
            ', ',
            ' ' + $t('%1BM') + ' ',
        );
        return {
            status: UitpasClientCredentialsStatus.NoPermissions,
            human: $t('%1BN') + organizers,
        };
    }
    const missingPermissions = neededPermissions.filter(
        (needed) => !item.permissions.includes(needed.permission),
    );
    if (missingPermissions.length > 0) {
        const missingPermissionsHuman = Formatter.joinLast(
            missingPermissions.map((p) => p.human),
            ', ',
            ' ' + $t('%1BM') + ' ',
        );
        return {
            status: UitpasClientCredentialsStatus.MissingPermissions,
            human: $t('%1BO') + missingPermissionsHuman,
        };
    }
    return {
        status: UitpasClientCredentialsStatus.Ok,
    };
}
