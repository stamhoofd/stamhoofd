import { logs, SeverityNumber } from '@opentelemetry/api';
import { UitpasOrganizerResponse, UitpasOrganizersResponse } from '@stamhoofd/structures';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { uitpasRequestTimeout } from './uitpasRequests.js';

const logger = logs.getLogger('@stamhoofd/backend');

type OrganizersResponse = {
    totalItems: number;
    member: Array<{
        id: string;
        name: string;
    }>;
};

function assertIsOrganizersResponse(json: unknown): asserts json is OrganizersResponse {
    if (
        typeof json !== 'object' ||
        json === null ||
        !('totalItems' in json) ||
        typeof json.totalItems !== 'number' ||
        !('member' in json) ||
        !Array.isArray(json.member) ||
        !json.member.every(
            (member: unknown) =>
                typeof member === 'object' &&
                member !== null &&
                'id' in member &&
                typeof member.id === 'string' &&
                'name' in member &&
                typeof member.name === 'string',
        )
    ) {
        void reportException({
            error: new Error('UiTPAS returned invalid organizers'),
            boundary: 'backend.uitpas.invalid_organizers',
            logger,
            body: 'Invalid response when searching for UiTPAS organizers',
        });
        throw new SimpleError({
            code: 'invalid_response_searching_uitpas_organizers',
            message: 'Invalid response when searching for UiTPAS organizers',
            human: $t('%1Ba'),
        });
    }
}

export async function searchUitpasOrganizers(
    access_token: string,
    name: string,
): Promise<UitpasOrganizersResponse> {
    // uses platform credentials
    // https://docs.publiq.be/docs/uitpas/uitpas-api/reference/operations/list-organizers
    if (name === '') {
        throw new SimpleError({
            code: 'empty_uitpas_organizer_name',
            message: 'Empty name when searching for UiTPAS organizers',
            human: $t('%1Bb'),
        });
    }
    const baseUrl = `${STAMHOOFD.UITPAS_API_URL}/organizers`;
    const params = new URLSearchParams();
    params.append('name', name);
    params.append('limit', '200');
    const url = `${baseUrl}?${params.toString()}`;
    const myHeaders = new Headers();
    myHeaders.append('Authorization', 'Bearer ' + access_token);
    myHeaders.append('Accept', 'application/json');
    const requestOptions = {
        method: 'GET',
        headers: myHeaders,
        signal: AbortSignal.timeout(uitpasRequestTimeout),
    };
    const response = await fetch(url, requestOptions).catch(() => {
        // Handle network errors
        throw new SimpleError({
            code: 'uitpas_unreachable_searching_organizers',
            message: 'Network issue when searching for UiTPAS organizers',
            human: $t('%a8v'),
        });
    });
    if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        logger.emit({
            body: 'UiTPAS organizer search failed',
            severityNumber: SeverityNumber.WARN,
            attributes: { statusCode: response.status },
        });
        throw new SimpleError({
            code: 'unsuccessful_response_searching_uitpas_organizers',
            message: 'Unsuccessful response when searching for UiTPAS organizers',
            human: $t('%18C'),
        });
    }
    const json = await response.json().catch(() => {
        // Handle JSON parsing errors
        throw new SimpleError({
            code: 'invalid_json_searching_uitpas_organizers',
            message: 'Invalid json when searching for UiTPAS organizers',
            human: $t('%18A'),
        });
    });

    assertIsOrganizersResponse(json);
    const organizersResponse = new UitpasOrganizersResponse();
    organizersResponse.totalItems = json.totalItems;
    organizersResponse.member = json.member.map((member) => {
        const organizer = new UitpasOrganizerResponse();
        organizer.id = member.id;
        organizer.name = member.name;
        return organizer;
    });
    return organizersResponse;
}
