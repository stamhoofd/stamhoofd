import { context, propagation, trace } from '@opentelemetry/api';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { initializeTelemetry } from '@stamhoofd/node-application';
import { Request } from '@stamhoofd/node-endpoints';
import { OrganizationFactory, Token, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { BuckarooSettings, Organization, Permissions, Version } from '@stamhoofd/structures';
import { SessionService } from '../../../../services/SessionService.js';

import { TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { GetOrganizationEndpoint } from './GetOrganizationEndpoint.js';

describe('Endpoint.GetOrganization', () => {
    // Test endpoint
    const endpoint = new GetOrganizationEndpoint();

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    test('Get organization as signed in user', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        const token = await SessionService.createSession(user);

        const r = Request.buildJson('GET', '/v3/organization', organization.getApiHost());
        r.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, r);
        expect(response.body).toBeDefined();

        if (!(response.body instanceof Organization)) {
            throw new Error('Expected Organization');
        }

        expect(response.body.id).toEqual(organization.id);
        expect(response.body.privateMeta).toEqual(null);
    });

    test('scopes organization lookup, authentication and assembly to the caller trace', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        const token = await SessionService.createSession(user);
        const request = Request.buildJson('GET', '/v3/organization', organization.getApiHost());
        request.headers.authorization = 'Bearer ' + token.accessToken;

        const exporter = new InMemorySpanExporter();
        const telemetry = initializeTelemetry('api', {
            traces: () => new SimpleSpanProcessor({ exporter }),
        });
        try {
            await trace.getTracer('test').startActiveSpan('test.organization', async (span) => {
                try {
                    await testServer.test(endpoint, request);
                } finally {
                    span.end();
                }
            });
            const spans = exporter.getFinishedSpans();
            const caller = spans.find((span) => span.name === 'test.organization')!;
            const assembly = spans.find((span) => span.name === 'organization.assemble')!;
            const expectedParents = [
                ['organization.resolve_scope', caller],
                ['auth.authenticate', caller],
                ['organization.assemble', caller],
                ['organization.period_groups', assembly],
                ['organization.webshop_previews', assembly],
            ] as const;
            for (const [name, parent] of expectedParents) {
                const stages = spans.filter((span) => span.name === name);
                expect(stages).toHaveLength(1);
                expect(stages[0]!.parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
                expect(stages[0]!.spanContext().traceId).toBe(parent.spanContext().traceId);
                expect(stages[0]!.attributes).toEqual({});
            }
        } finally {
            await telemetry.shutdown();
            context.disable();
            propagation.disable();
            trace.disable();
        }
    });

    test('Get organization as admin', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.Read,
            }),
        }).create();

        const token = await SessionService.createSession(user);

        const r = Request.buildJson('GET', '/v3/organization', organization.getApiHost());
        r.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, r);
        expect(response.body).toBeDefined();

        if (!(response.body instanceof Organization)) {
            throw new Error('Expected Organization');
        }

        expect(response.body.id).toEqual(organization.id);
        expect(response.body.privateMeta).not.toEqual(null);
    });

    test('The Buckaroo secret is not returned to admins', async () => {
        const organization = await new OrganizationFactory({}).create();
        organization.privateMeta.buckarooSettings = BuckarooSettings.create({
            key: 'website-key',
            secret: 'buckaroo-secret',
        });
        await organization.save();

        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.Read,
            }),
        }).create();
        const token = await SessionService.createSession(user);

        const r = Request.buildJson('GET', '/v3/organization', organization.getApiHost());
        r.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, r);
        expect(response.body.privateMeta?.buckarooSettings?.key).toEqual('website-key');
        expect(response.body.privateMeta?.buckarooSettings?.secret).toEqual(
            BuckarooSettings.placeholderSecret,
        );
        expect(JSON.stringify(response.body.encode({ version: Version }))).not.toContain(
            'buckaroo-secret',
        );
    });

    test('Get organization as admin of a different organization', async () => {
        const organization = await new OrganizationFactory({}).create();
        const organization2 = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization: organization2,
            permissions: Permissions.create({
                level: PermissionLevel.Read,
            }),
        }).create();

        const token = await SessionService.createSession(user);

        const r = Request.buildJson('GET', '/v3/organization', organization.getApiHost());
        r.headers.authorization = 'Bearer ' + token.accessToken;

        const response = await testServer.test(endpoint, r);
        expect(response.body).toBeDefined();
        expect(response.body.privateMeta).toEqual(null);
    });
});
