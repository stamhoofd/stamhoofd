import { logs, SeverityNumber } from '@opentelemetry/api';
import type {
    ConvertArrayToPatchableArray,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import { PatchableArrayDecoder, StringDecoder, patchObject } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { RegistrationPeriod as RegistrationPeriodStruct } from '@stamhoofd/structures';

import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { Group, Organization, Platform, Registration, RegistrationPeriod } from '@stamhoofd/models';
import { RegistrationPeriodService } from '@stamhoofd/models/services/RegistrationPeriodService.js';
import { SQL } from '@stamhoofd/node-sql';
import { Context } from '../../../helpers/Context.js';
import { PeriodHelper } from '../../../helpers/PeriodHelper.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type Body = PatchableArrayAutoEncoder<RegistrationPeriodStruct>;
type ResponseBody = RegistrationPeriodStruct[];

/**
 * One endpoint to create, patch and delete members and their registrations and payments
 */

export class PatchRegistrationPeriodsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new PatchableArrayDecoder(
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        RegistrationPeriodStruct as any,
        RegistrationPeriodStruct.patchType(),
        StringDecoder,
    ) as any as Decoder<ConvertArrayToPatchableArray<RegistrationPeriodStruct[]>>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/registration-periods', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    static async isCurrentRegistrationPeriod(organizationId: string | null, periodId: string) {
        if (organizationId === null) {
            const platform = await Platform.getSharedStruct();
            if (STAMHOOFD.userMode === 'platform') {
                return platform.period.id === periodId;
            }
            throw new SimpleError({
                code: 'only_platform',
                message: 'Period id should only be used if userMode is platform',
                human: $t('%1AD'),
            });
        }

        const organization = await Organization.getByID(organizationId);
        if (!organization) {
            throw new SimpleError({
                code: 'not_found',
                statusCode: 404,
                message: 'Organization not found',
            });
        }

        return organization.periodId === periodId;
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setUserOrganizationScope();
        await Context.authenticate();

        // Fast throw first (more in depth checking for patches later)
        if (organization) {
            if (!(await Context.auth.hasFullAccess(organization.id))) {
                throw Context.auth.error();
            }
        } else {
            if (!Context.auth.hasPlatformFullAccess()) {
                throw Context.auth.error();
            }
        }

        const deletePeriods: RegistrationPeriod[] = [];

        for (const id of request.body.getDeletes()) {
            const model = await RegistrationPeriod.getByID(id);

            if (!model || model.organizationId !== (organization?.id ?? null)) {
                throw new SimpleError({
                    code: 'not_found',
                    statusCode: 404,
                    message: 'Registration period not found',
                });
            }

            const registration = await Registration.select()
                .join(
                    SQL.innerJoin(SQL.table(Group.table)).where(
                        SQL.column(Group.table, 'id'),
                        SQL.column(Registration.table, 'groupId'),
                    ),
                )
                .where(SQL.column(Group.table, 'periodId'), model.id)
                .where(SQL.column(Group.table, 'deletedAt'), null)
                .whereNot(SQL.column(Registration.table, 'registeredAt'), null)
                .where(SQL.column(Registration.table, 'deactivatedAt'), null)
                .first(false);

            if (registration) {
                throw new SimpleError({
                    code: 'period_has_registrations',
                    message: 'Cannot delete a registration period that has registrations',
                    human: $t('%ZtA'),
                });
            }

            deletePeriods.push(model);
        }

        const periods: RegistrationPeriod[] = [];

        for (const { put } of request.body.getPuts()) {
            if (put.endDate < put.startDate) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: $t('%1Gv'),
                    field: 'endDate',
                });
            }

            const period = new RegistrationPeriod();
            period.id = put.id;
            period.customName = put.customName;
            period.startDate = put.startDate;
            period.endDate = put.endDate;
            period.locked = put.locked;
            period.settings = put.settings;
            period.organizationId = organization?.id ?? null;

            if (put.locked === true) {
                // current period cannot be locked
                const isCurrentRegistrationPeriod =
                    await PatchRegistrationPeriodsEndpoint.isCurrentRegistrationPeriod(
                        period.organizationId,
                        period.id,
                    );

                if (isCurrentRegistrationPeriod) {
                    throw new SimpleError({
                        code: 'cannot_lock_current_period',
                        message: 'Current registration period cannot be locked',
                        human: $t('%EJ'),
                    });
                }
            }

            await period.save();
            await RegistrationPeriodService.updatePreviousNextPeriods(
                period.organizationId,
                period,
            );
            periods.push(period);
        }

        for (const patch of request.body.getPatches()) {
            const model = await RegistrationPeriod.getByID(patch.id);

            if (!model || model.organizationId !== (organization?.id ?? null)) {
                throw new SimpleError({
                    code: 'not_found',
                    statusCode: 404,
                    message: 'Registration period not found',
                });
            }

            if (patch.locked === true) {
                // current period cannot be locked
                const isCurrentRegistrationPeriod =
                    await PatchRegistrationPeriodsEndpoint.isCurrentRegistrationPeriod(
                        model.organizationId,
                        model.id,
                    );

                if (isCurrentRegistrationPeriod) {
                    throw new SimpleError({
                        code: 'cannot_lock_current_period',
                        message: 'Current registration period cannot be locked',
                        human: $t('%EJ'),
                    });
                }
            }

            if (patch.startDate !== undefined) {
                model.startDate = patch.startDate;
            }

            if (patch.endDate !== undefined) {
                model.endDate = patch.endDate;
            }

            // only check if start or end date is patched
            if ((patch.startDate || patch.endDate) && model.endDate < model.startDate) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: $t('%1Gv'),
                    field: 'endDate',
                });
            }

            if (patch.locked !== undefined) {
                model.locked = patch.locked;
            }

            if (patch.settings !== undefined) {
                model.settings = patchObject(model.settings, patch.settings);
            }

            if (patch.customName !== undefined) {
                model.customName = patch.customName;
            }

            await RegistrationPeriodService.updatePreviousNextPeriods(model.organizationId, model);
            await model.save();

            // Schedule patch of all groups in this period
            PeriodHelper.updateGroupsInPeriod(model).catch((error) => {
                void reportException('backend.registration_period.update_groups', error);
                logger.emit({
                    body: 'Failed to update groups in registration period',
                    severityNumber: SeverityNumber.ERROR,
                });
            });

            periods.push(model);
        }

        for (const model of deletePeriods) {
            // Delete all groups in this period
            const q = Group.delete().where('periodId', model.id);
            if (organization) {
                q.where('organizationId', organization.id);
            }
            await q;

            // Now delete the model
            await model.delete();
            await RegistrationPeriodService.updatePreviousNextPeriods(model.organizationId);
        }

        // Clear platform cache
        await Platform.clearCache();

        return new Response(periods.map((p) => p.getStructure()));
    }
}
