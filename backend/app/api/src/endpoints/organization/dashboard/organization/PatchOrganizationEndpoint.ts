import type {
    AutoEncoderPatchType,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import {
    cloneObject,
    isPatchableArray,
    isPatchMap,
    ObjectData,
    PatchableArray,
    PatchMap,
    patchObject,
} from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import {
    Organization,
    OrganizationRegistrationPeriod,
    PayconiqPayment,
    Platform,
    RegistrationPeriod,
    StripeAccount,
    Webshop,
} from '@stamhoofd/models';
import type { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import type {
    Company,
    Platform as PlatformStruct,
    ResourcePermissions,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    BuckarooSettings,
    MemberResponsibility,
    OrganizationMetaData,
    Organization as OrganizationStruct,
    PayconiqAccount,
    PaymentMethod,
    PaymentMethodHelper,
    PermissionRoleDetailed,
    PermissionRoleForResponsibility,
    UitpasClientCredentialsStatus,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { BuckarooHelper } from '../../../../helpers/BuckarooHelper.js';
import { DeletionLogService } from '../../../../services/DeletionLogService.js';
import { OrganizationAnonymizationService } from '../../../../services/OrganizationAnonymizationService.js';
import { Context } from '../../../../helpers/Context.js';
import { MemberUserSyncer } from '../../../../helpers/MemberUserSyncer.js';
import { RecordAnswerHelper } from '../../../../helpers/RecordAnswerHelper.js';
import { sanitizeTranslatedRichText } from '../../../../helpers/RichTextSanitizer.js';
import { SetupStepUpdater } from '../../../../helpers/SetupStepUpdater.js';
import { TagHelper } from '../../../../helpers/TagHelper.js';
import { validateAttendanceDaysBefore } from '../../../../helpers/validateAttendanceDaysBefore.js';
import { validateIcons } from '../../../../helpers/validateIcons.js';
import { WebshopMetaGuard } from '../../../../helpers/WebshopMetaGuard.js';
import { ViesService } from '@stamhoofd/vies';
import { UitpasService } from '../../../../services/uitpas/UitpasService.js';
import { VATService } from '../../../../services/VATService.js';
import { isAbortedError, isCanceledError } from '@stamhoofd/queues';

type Params = Record<string, never>;
type Query = undefined;
type Body = AutoEncoderPatchType<OrganizationStruct>;
type ResponseBody = OrganizationStruct;

/**
 * One endpoint to create, patch and delete groups. Usefull because on organization setup, we need to create multiple groups at once. Also, sometimes we need to link values and update multiple groups at once
 */

export class PatchOrganizationEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = OrganizationStruct.patchType() as Decoder<
        AutoEncoderPatchType<OrganizationStruct>
    >;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/organization', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        if (!(await Context.auth.hasSomeAccess(organization.id))) {
            throw Context.auth.error();
        }

        if (!organization.active && !Context.auth.hasPlatformFullAccess()) {
            throw new SimpleError({
                code: 'permission_denied',
                message: 'You do not have permissions to edit an inactive organization',
                human: $t('%EV'),
                statusCode: 403,
            });
        }

        // check if organization ID matches
        if (request.body.id !== organization.id) {
            throw new SimpleError({
                code: 'invalid_id',
                message:
                    'You cannot modify an organization with a different ID than the organization you are signed in for',
                statusCode: 403,
            });
        }

        if (request.body.privateMeta?.isPatch() && request.body.privateMeta.responsibilities) {
            this.assertNoJudicialRecordMinimumAge(request.body.privateMeta.responsibilities);
        }

        const errors = new SimpleErrors();
        let shouldUpdateSetupSteps = false;
        let shouldUpdateVATExcempt = false;
        let shouldUpdateUserPermissions = false;
        let updateTags = false;

        if (await Context.auth.hasFullAccess(organization.id)) {
            if (request.body.name) {
                const platform = await Platform.getSharedStruct();

                if (
                    platform.config.onlyAdminCanChangeOrganizationName &&
                    !Context.auth.hasPlatformFullAccess() &&
                    organization.name !== request.body.name
                )
                    throw Context.auth.error({
                        message: 'Only platform admin can change organization name',
                        human: $t('%Zzx'),
                    });

                if (request.body.name.length < 2) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Name is too short',
                        field: 'name',
                        human: $t('%1L7'),
                    });
                }
                organization.name = request.body.name ?? organization.name;
            }

            if (request.body.website !== undefined) {
                organization.website = request.body.website;
            }

            if (request.body.language !== undefined) {
                organization.language = request.body.language;
            }

            if (request.body.address) {
                organization.address = organization.address.patch(request.body.address);
            }

            if (request.body.uri && request.body.uri !== organization.uri) {
                const slugified = Formatter.slug(request.body.uri);
                if (slugified.length > 100) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Field is too long',
                        human: $t('%EW'),
                        field: 'uri',
                    });
                }

                if (slugified.length < 3) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Field is too short',
                        human: $t('%EX'),
                        field: 'uri',
                    });
                }
                const alreadyExists = await Organization.getByURI(slugified);

                if (alreadyExists) {
                    throw new SimpleError({
                        code: 'name_taken',
                        message: 'An organization with the same URI already exists',
                        human: $t('%EY'),
                        field: 'uri',
                    });
                }

                organization.uri = slugified;
            }

            if (request.body.privateMeta && request.body.privateMeta.isPatch()) {
                organization.privateMeta.emails = request.body.privateMeta.emails.applyTo(
                    organization.privateMeta.emails,
                );
                if (request.body.privateMeta.emails) {
                    shouldUpdateSetupSteps = true;
                }

                organization.privateMeta.premises = patchObject(
                    organization.privateMeta.premises,
                    request.body.privateMeta.premises,
                );
                if (request.body.privateMeta.premises) {
                    shouldUpdateSetupSteps = true;
                }
                organization.privateMeta.roles = request.body.privateMeta.roles.applyTo(
                    organization.privateMeta.roles,
                );
                if (request.body.privateMeta.roles) {
                    for (const role of organization.privateMeta.roles) {
                        role.compress();
                    }
                }
                organization.privateMeta.responsibilities =
                    request.body.privateMeta.responsibilities.applyTo(
                        organization.privateMeta.responsibilities,
                    );
                if (request.body.privateMeta.responsibilities) {
                    for (const responsibility of organization.privateMeta.responsibilities) {
                        responsibility.compress();
                    }
                }
                organization.privateMeta.inheritedResponsibilityRoles =
                    request.body.privateMeta.inheritedResponsibilityRoles.applyTo(
                        organization.privateMeta.inheritedResponsibilityRoles,
                    );
                if (request.body.privateMeta.inheritedResponsibilityRoles) {
                    for (const role of organization.privateMeta.inheritedResponsibilityRoles) {
                        role.compress();
                    }
                }
                organization.privateMeta.privateKey =
                    request.body.privateMeta.privateKey ?? organization.privateMeta.privateKey;
                const previousFlags = organization.privateMeta.featureFlags;
                const featureFlags: string[] = patchObject(
                    previousFlags,
                    request.body.privateMeta.featureFlags,
                );
                Context.auth.checkFeatureFlagChanges(previousFlags, featureFlags);

                organization.privateMeta.featureFlags = featureFlags;
                organization.privateMeta.externalSyncData = patchObject(
                    organization.privateMeta.externalSyncData,
                    request.body.privateMeta.externalSyncData,
                );
                organization.privateMeta.externalGroupNumber = patchObject(
                    organization.privateMeta.externalGroupNumber,
                    request.body.privateMeta.externalGroupNumber,
                );
                organization.privateMeta.balanceNotificationSettings = patchObject(
                    organization.privateMeta.balanceNotificationSettings,
                    request.body.privateMeta.balanceNotificationSettings,
                );
                organization.privateMeta.invoiceSettings = patchObject(
                    organization.privateMeta.invoiceSettings,
                    request.body.privateMeta.invoiceSettings,
                );
                organization.privateMeta.recordAnswers =
                    request.body.privateMeta.recordAnswers.applyTo(
                        organization.privateMeta.recordAnswers,
                    );
                organization.privateMeta.requireTwoFactor = patchObject(
                    organization.privateMeta.requireTwoFactor,
                    request.body.privateMeta.requireTwoFactor,
                );

                if (request.body.privateMeta.responsibilities || request.body.privateMeta.roles) {
                    shouldUpdateUserPermissions = true;
                }

                if (request.body.privateMeta.mollieProfile !== undefined) {
                    organization.privateMeta.mollieProfile = patchObject(
                        organization.privateMeta.mollieProfile,
                        request.body.privateMeta.mollieProfile,
                    );
                }

                if (request.body.privateMeta.useTestPayments !== undefined) {
                    organization.privateMeta.useTestPayments =
                        request.body.privateMeta.useTestPayments;
                }

                // Apply payconiq patch
                if (request.body.privateMeta.payconiqAccounts !== undefined) {
                    const originalAccounts = organization.privateMeta.payconiqAccounts;

                    // Ignore patches of payconiq accounts which contain a placeholder key
                    organization.privateMeta.payconiqAccounts = patchObject(
                        organization.privateMeta.payconiqAccounts,
                        cloneObject(request.body.privateMeta.payconiqAccounts as any),
                    );

                    for (const account of organization.privateMeta.payconiqAccounts) {
                        if (account.apiKey === PayconiqAccount.placeholderApiKey) {
                            // Reset back to original
                            organization.privateMeta.payconiqAccounts = originalAccounts;
                            break;
                        }

                        if (account.merchantId === null) {
                            const payment = await PayconiqPayment.createTest(organization, account);

                            if (!payment) {
                                throw new SimpleError({
                                    code: 'invalid_field',
                                    message: $t('%a6S'),
                                    field: 'payconiqAccounts',
                                });
                            }

                            // Save merchant id
                            const decoded = PayconiqAccount.decode(
                                new ObjectData(
                                    {
                                        ...(payment as any).creditor,
                                        id: account.id,
                                        apiKey: account.apiKey,
                                    },
                                    { version: 0 },
                                ),
                            );

                            account.merchantId = decoded.merchantId;
                            account.callbackUrl = decoded.callbackUrl;
                            account.profileId = decoded.profileId;
                            account.name = decoded.name;
                            account.iban = decoded.iban;
                        }
                    }
                }

                if (request.body.privateMeta.buckarooSettings !== undefined) {
                    if (request.body.privateMeta.buckarooSettings === null) {
                        organization.privateMeta.buckarooSettings = null;
                    } else {
                        organization.privateMeta.buckarooSettings =
                            organization.privateMeta.buckarooSettings ??
                            BuckarooSettings.create({});
                        const originalSecret = organization.privateMeta.buckarooSettings.secret;
                        organization.privateMeta.buckarooSettings.patchOrPut(
                            request.body.privateMeta.buckarooSettings,
                        );

                        if (
                            organization.privateMeta.buckarooSettings.secret ===
                            BuckarooSettings.placeholderSecret
                        ) {
                            organization.privateMeta.buckarooSettings.secret = originalSecret;
                        }

                        // Validate buckaroo settings
                        const buckaroo = new BuckarooHelper(
                            organization.privateMeta.buckarooSettings.key,
                            organization.privateMeta.buckarooSettings.secret,
                            organization.privateMeta.useTestPayments ??
                                STAMHOOFD.environment !== 'production',
                        );

                        if (!(await buckaroo.createTest())) {
                            throw new SimpleError({
                                code: 'invalid_field',
                                message: $t('%a4o'),
                                field: 'buckarooSettings',
                            });
                        }
                    }
                }

                if (
                    request.body.privateMeta.registrationPaymentConfiguration?.stripeAccountId !==
                    undefined
                ) {
                    if (
                        request.body.privateMeta.registrationPaymentConfiguration
                            .stripeAccountId !== null
                    ) {
                        const account = await StripeAccount.getByID(
                            request.body.privateMeta.registrationPaymentConfiguration
                                .stripeAccountId,
                        );
                        if (!account || account.organizationId !== organization.id) {
                            throw new SimpleError({
                                code: 'invalid_field',
                                message: $t('%a2Q'),
                                field: 'registrationPaymentConfiguration.stripeAccountId',
                            });
                        }
                    }
                    organization.privateMeta.registrationPaymentConfiguration.stripeAccountId =
                        request.body.privateMeta.registrationPaymentConfiguration.stripeAccountId;
                }
            }

            if (request.body.meta) {
                if (request.body.meta.companies) {
                    await this.validateCompanies(organization, request.body.meta.companies);
                    shouldUpdateSetupSteps = true;
                    shouldUpdateVATExcempt = true;
                }

                if (request.body.meta.recordsConfiguration?.recordCategories) {
                    RecordAnswerHelper.throwIfPatchOrPutIsInvalid(
                        organization.meta.recordsConfiguration.recordCategories,
                        request.body.meta.recordsConfiguration.recordCategories,
                    );
                }

                if (request.body.meta.financialSupport) {
                    if (STAMHOOFD.userMode === 'platform') {
                        // can only set financial support settings on platform if userMode platform
                        request.body.meta.financialSupport = null;
                    }
                }

                const savedPackages = organization.meta.packages;
                const savedTypeNames = new Map(
                    organization.meta.eventTypes.map((t) => [t.id, t.name]),
                );
                organization.meta.patchOrPut(request.body.meta);
                organization.meta.packages = savedPackages;

                const { eventTypes, platformEventTypes } = request.body.meta;
                // Not for other changes: the platform can have added a type with the same name since
                if (
                    [eventTypes, platformEventTypes].some((types) =>
                        isPatchableArray(types) ? types.changes.length > 0 : !!types,
                    )
                ) {
                    this.validateEventTypes(
                        organization,
                        await Platform.getSharedStruct(),
                        savedTypeNames,
                    );
                }

                // check payconiq + mollie
                if (request.body.meta.registrationPaymentConfiguration) {
                    if (
                        !organization.privateMeta.payconiqApiKey &&
                        !organization.privateMeta.buckarooSettings?.paymentMethods.includes(
                            PaymentMethod.Payconiq,
                        )
                    ) {
                        const i = organization.meta.paymentMethods.findIndex(
                            (p) => p == PaymentMethod.Payconiq,
                        );
                        if (i !== -1) {
                            throw new SimpleError({
                                code: 'invalid_field',
                                message: $t('%a4i'),
                                field: 'paymentMethods',
                            });
                        }
                    }

                    // check payconiq + mollie
                    if (
                        !organization.privateMeta.mollieOnboarding ||
                        !organization.privateMeta.mollieOnboarding.canReceivePayments
                    ) {
                        let stripe: StripeAccount | undefined = undefined;
                        if (
                            organization.privateMeta.registrationPaymentConfiguration
                                .stripeAccountId
                        ) {
                            stripe = await StripeAccount.getByID(
                                organization.privateMeta.registrationPaymentConfiguration
                                    .stripeAccountId,
                            );
                        }

                        const i = organization.meta.paymentMethods.findIndex((p) => {
                            if (p === PaymentMethod.Payconiq) return;
                            if (p === PaymentMethod.Transfer) return;
                            if (p === PaymentMethod.PointOfSale) return;

                            if (
                                !organization.privateMeta.buckarooSettings?.paymentMethods.includes(
                                    p,
                                )
                            ) {
                                if (!stripe?.meta.paymentMethods.includes(p)) {
                                    return true;
                                }
                            }
                        });
                        if (i !== -1) {
                            throw new SimpleError({
                                code: 'invalid_field',
                                message: $t('%a5B', {
                                    paymentMethod: PaymentMethodHelper.getName(
                                        organization.meta.paymentMethods[i],
                                    ),
                                }),
                                field: 'paymentMethods',
                            });
                        }
                    }
                }

                if (
                    request.body.meta?.tags &&
                    (Array.isArray(request.body.meta?.tags) ||
                        request.body.meta?.tags.changes.length > 0)
                ) {
                    if (!Context.auth.hasPlatformFullAccess()) {
                        throw Context.auth.error();
                    }

                    const cleanedPatch = OrganizationMetaData.patch({
                        tags: request.body.meta.tags as any,
                    });

                    const platform = await Platform.getShared();
                    const patchedMeta: OrganizationMetaData = organization.meta.patch(cleanedPatch);
                    for (const tag of patchedMeta.tags) {
                        if (!platform.config.tags.find((t) => t.id === tag)) {
                            throw new SimpleError({
                                code: 'invalid_tag',
                                message: 'Invalid tag',
                                statusCode: 400,
                            });
                        }
                    }

                    organization.meta.tags = TagHelper.getAllTagsFromHierarchy(
                        patchedMeta.tags,
                        platform.config.tags,
                    );

                    updateTags = true;
                }

                if (request.body.meta.uitpasClientCredentialsStatus) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'You cannot set the uitpasClientCredentialsStatus manually',
                        human: $t('%1BB'),
                    });
                }

                if (request.body.meta.uitpasOrganizerId) {
                    const oldStatus = organization.meta.uitpasClientCredentialsStatus;
                    // re-evaluate the status
                    if (oldStatus !== UitpasClientCredentialsStatus.NotConfigured) {
                        organization.meta.uitpasClientCredentialsStatus =
                            UitpasClientCredentialsStatus.NotChecked;
                        organization.meta.uitpasOrganizerId = request.body.meta.uitpasOrganizerId;
                        const { status } = await UitpasService.checkPermissionsFor(
                            organization.id,
                            organization.meta.uitpasOrganizerId,
                        );
                        organization.meta.uitpasClientCredentialsStatus = status;
                    }

                    // human message is ignored here
                    // if (human) {
                    //     const e = new SimpleError({
                    //         code: 'uitpas-client-credentials-error',
                    //         message: 'set-uitpas-credentials-returned-human-message',
                    //         human: human,
                    //     })
                    //     errors.addError(e)
                    // }
                }
            }

            // Removed right before saving: a failure blocks the save, and a validation error
            // further down keeps the entry
            let removeFromDeletionLog = false;

            if (
                request.body.anonymizeAfter !== undefined &&
                request.body.anonymizeAfter?.getTime() !== organization.anonymizeAfter?.getTime()
            ) {
                if (!Context.auth.hasPlatformFullAccess()) {
                    throw Context.auth.error($t('%aAu'));
                }
                if (organization.anonymizedAt) {
                    throw new SimpleError({
                        code: 'organization_anonymized',
                        message: 'This organization is anonymized already',
                        human: $t('%aDH'),
                    });
                }

                if (request.body.anonymizeAfter === null) {
                    // Anonymizing it can have started and failed
                    removeFromDeletionLog = true;
                } else if (STAMHOOFD.userMode !== 'organization') {
                    throw new SimpleError({
                        code: 'anonymization_not_supported',
                        message: 'An organization of a platform is archived, not anonymized',
                        human: $t('%aBB'),
                        field: 'anonymizeAfter',
                    });
                } else if (request.body.active ?? organization.active) {
                    throw new SimpleError({
                        code: 'organization_active',
                        message: 'Cannot anonymize an active organization',
                        human: $t('%aBp'),
                        field: 'anonymizeAfter',
                    });
                } else if (await OrganizationAnonymizationService.isSeller(organization)) {
                    throw new SimpleError({
                        code: 'organization_is_seller',
                        message:
                            'Cannot anonymize an organization that charges other organizations',
                        human: $t('%aC3'),
                        field: 'anonymizeAfter',
                    });
                }
                organization.anonymizeAfter = request.body.anonymizeAfter;
            }

            if (request.body.active !== undefined) {
                if (!Context.auth.hasPlatformFullAccess()) {
                    throw Context.auth.error($t('%EZ'));
                }
                if (request.body.active && organization.anonymizedAt) {
                    throw new SimpleError({
                        code: 'organization_anonymized',
                        message: 'An anonymized organization cannot be activated again',
                        human: $t('%aEg'),
                    });
                }

                if (request.body.active && !organization.active) {
                    // Cancels the termination, also when anonymizing it already started and failed
                    organization.anonymizeAfter = null;
                    organization.inactivityNoticeAt = null;
                    removeFromDeletionLog = true;
                } else if (!request.body.active && organization.active) {
                    // The data is kept, unless an anonymization date was set above
                    organization.inactivityNoticeAt = null;
                }
                organization.active = request.body.active;
            }

            if (request.body.uri) {
                if (!Context.auth.hasPlatformFullAccess()) {
                    throw Context.auth.error();
                }

                const uriExists = await Organization.getByURI(request.body.uri);

                if (uriExists && uriExists.id !== organization.id) {
                    throw new SimpleError({
                        code: 'name_taken',
                        message: 'An organization with the same name already exists',
                        human: $t('%D2'),
                        field: 'name',
                    });
                }

                organization.uri = request.body.uri;
            }

            if (request.body.period) {
                const organizationPeriod = await OrganizationRegistrationPeriod.getByID(
                    request.body.period.id,
                );
                if (!organizationPeriod || organizationPeriod.organizationId !== organization.id) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'The period you want to set does not exist (anymore)',
                        human: $t('%15h'),
                        field: 'period',
                    });
                }

                if (organizationPeriod.periodId !== organization.periodId) {
                    const period = await RegistrationPeriod.getByID(organizationPeriod.periodId);
                    if (
                        !period ||
                        (period.organizationId && period.organizationId !== organization.id)
                    ) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'The period you want to set does not exist (anymore)',
                            human: $t('%15h'),
                            field: 'period',
                        });
                    }

                    if (STAMHOOFD.userMode === 'organization' && period.organizationId === null) {
                        // period should always have organization id if userMode is organization
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'The period has no organization id',
                            human: $t('%1Gw'),
                            field: 'period',
                        });
                    }

                    if (period.locked) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'The period you want to set is already closed',
                            human: $t('%1X8'),
                            field: 'period',
                        });
                    }

                    const struct = period.getBaseStructure();
                    if (struct.switchDate && struct.switchDate > new Date()) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'The period you want to set has not started yet',
                            human: $t('%1ca', { date: Formatter.date(struct.switchDate) }),
                            field: 'period',
                        });
                    }

                    if (period.organizationId === null) {
                        // Not allowed to return to a period lower than the currently active platform period
                        const platform = await Platform.getShared();
                        const platformPeriod = await RegistrationPeriod.getByID(platform.periodId);
                        if (platformPeriod) {
                            if (period.startDate < platformPeriod.startDate) {
                                throw new SimpleError({
                                    code: 'invalid_field',
                                    message:
                                        'Cannot return to period with a start date before the currently active platform period',
                                    human: $t('%1Wt', {}),
                                    field: 'period',
                                });
                            }
                        }
                    }

                    organization.periodId = period.id;
                    shouldUpdateSetupSteps = true;
                }
            }

            // Save the organization
            if (removeFromDeletionLog) {
                await DeletionLogService.remove({ type: 'organization', id: organization.id });
            }
            await organization.save();
        } else {
            if (
                request.body.name ||
                request.body.address ||
                request.body.website ||
                request.body.meta?.companies ||
                request.body.meta?.recordsConfiguration ||
                request.body.meta?.registrationPaymentConfiguration
            ) {
                throw new SimpleError({
                    code: 'permission_denied',
                    message: 'You do not have permissions to edit the organization settings',
                    statusCode: 403,
                });
            }

            // Give users without full access permission to alter responsibilities in order to give other users permissions to resources they also have full permissions to
            if (request.body.privateMeta && request.body.privateMeta.isPatch()) {
                if (request.body.privateMeta.inheritedResponsibilityRoles) {
                    const patchableArray: PatchableArrayAutoEncoder<PermissionRoleForResponsibility> =
                        new PatchableArray();

                    for (const patch of request.body.privateMeta.inheritedResponsibilityRoles.getPatches()) {
                        const resources: Map<
                            PermissionsResourceType,
                            Map<string, ResourcePermissions>
                        > = patch.resources.applyTo(
                            new Map<PermissionsResourceType, Map<string, ResourcePermissions>>(),
                        );

                        if (
                            !(await Context.auth.hasFullAccessForOrganizationResources(
                                request.body.id,
                                resources,
                            ))
                        ) {
                            throw new SimpleError({
                                code: 'permission_denied',
                                message:
                                    'You do not have permissions to edit inherited responsibility roles',
                                statusCode: 403,
                            });
                        }

                        patchableArray.addPatch(
                            PermissionRoleForResponsibility.patch({
                                id: patch.id,
                                resources: patch.resources,
                            }),
                        );
                    }

                    for (const {
                        put,
                        afterId,
                    } of request.body.privateMeta.inheritedResponsibilityRoles.getPuts()) {
                        const resources: Map<
                            PermissionsResourceType,
                            Map<string, ResourcePermissions>
                        > = put.resources;

                        if (
                            !(await Context.auth.hasFullAccessForOrganizationResources(
                                request.body.id,
                                resources,
                            ))
                        ) {
                            throw new SimpleError({
                                code: 'permission_denied',
                                message:
                                    'You do not have permissions to add inherited responsibility roles',
                                statusCode: 403,
                            });
                        }

                        const limitedPut = PermissionRoleForResponsibility.create({
                            id: put.id,
                            name: put.name,
                            responsibilityId: put.responsibilityId,
                            responsibilityGroupId: put.responsibilityGroupId,
                            resources: put.resources,
                        });

                        patchableArray.addPut(limitedPut, afterId);
                    }

                    organization.privateMeta = organization.privateMeta.patch({
                        inheritedResponsibilityRoles: patchableArray,
                    });
                }

                if (request.body.privateMeta.responsibilities) {
                    const patchableArray: PatchableArrayAutoEncoder<MemberResponsibility> =
                        new PatchableArray();

                    for (const patch of request.body.privateMeta.responsibilities.getPatches()) {
                        if (!patch.permissions) {
                            continue;
                        }

                        const resources: Map<
                            PermissionsResourceType,
                            Map<string, ResourcePermissions>
                        > = isPatchMap(patch.permissions.resources)
                            ? patch.permissions.resources.applyTo(
                                  new Map<
                                      PermissionsResourceType,
                                      Map<string, ResourcePermissions>
                                  >(),
                              )
                            : patch.permissions.resources;

                        if (
                            !(await Context.auth.hasFullAccessForOrganizationResources(
                                request.body.id,
                                resources,
                            ))
                        ) {
                            throw new SimpleError({
                                code: 'permission_denied',
                                message: 'You do not have permissions to edit responsibilities',
                                statusCode: 403,
                            });
                        }

                        patchableArray.addPatch(
                            MemberResponsibility.patch({
                                id: patch.id,
                                permissions: PermissionRoleForResponsibility.patch({
                                    resources: isPatchMap(patch.permissions.resources)
                                        ? patch.permissions.resources
                                        : new PatchMap(patch.permissions.resources),
                                }),
                            }),
                        );
                    }

                    if (request.body.privateMeta.responsibilities.getPuts().length > 0) {
                        throw new SimpleError({
                            code: 'permission_denied',
                            message: 'You do not have permissions to add responsibilities',
                            statusCode: 403,
                        });
                    }

                    organization.privateMeta = organization.privateMeta.patch({
                        responsibilities: patchableArray,
                    });
                }

                if (request.body.privateMeta.roles) {
                    const patchableArray: PatchableArrayAutoEncoder<PermissionRoleDetailed> =
                        new PatchableArray();

                    for (const patch of request.body.privateMeta.roles.getPatches()) {
                        const resources: Map<
                            PermissionsResourceType,
                            Map<string, ResourcePermissions>
                        > = patch.resources.applyTo(
                            new Map<PermissionsResourceType, Map<string, ResourcePermissions>>(),
                        );

                        if (
                            !(await Context.auth.hasFullAccessForOrganizationResources(
                                request.body.id,
                                resources,
                            ))
                        ) {
                            throw new SimpleError({
                                code: 'permission_denied',
                                message: 'You do not have permissions to edit roles',
                                statusCode: 403,
                            });
                        }

                        patchableArray.addPatch(
                            PermissionRoleDetailed.patch({
                                id: patch.id,
                                resources: patch.resources,
                            }),
                        );
                    }

                    if (request.body.privateMeta.roles.getPuts().length > 0) {
                        throw new SimpleError({
                            code: 'permission_denied',
                            message: 'You do not have permissions to add roles',
                            statusCode: 403,
                        });
                    }

                    organization.privateMeta = organization.privateMeta.patch({
                        roles: patchableArray,
                    });
                }

                await organization.save();
            }
        }

        // Only needed for permissions atm, so no put or delete here
        for (const struct of request.body.webshops.getPatches()) {
            const model = await Webshop.getByID(struct.id);

            if (!model || !(await Context.auth.canAccessWebshop(model, PermissionLevel.Full))) {
                errors.addError(Context.auth.error($t('%Ea')));
                continue;
            }

            if (struct.meta) {
                await WebshopMetaGuard.guardMeta(model.organizationId, struct.meta);
                model.meta.patchOrPut(struct.meta);
                if (struct.meta.description !== undefined) {
                    sanitizeTranslatedRichText(model.meta.description);
                }
            }

            if (struct.privateMeta) {
                WebshopMetaGuard.guardPrivateMeta(struct.privateMeta);
                model.privateMeta.patchOrPut(struct.privateMeta);
            }

            await model.save();
        }

        errors.throwIfNotEmpty();

        if (shouldUpdateSetupSteps) {
            await SetupStepUpdater.updateForOrganization(organization);
        }

        if (shouldUpdateVATExcempt) {
            const platform = await Platform.getShared();
            const sellingOrganizationId = platform.membershipOrganizationId;
            if (sellingOrganizationId) {
                const sellingOrganization = await Organization.getByID(sellingOrganizationId, true);

                await VATService.updateVATExcempt({
                    organization,
                    sellingOrganization,
                });
            }
        }

        if (shouldUpdateUserPermissions) {
            await MemberUserSyncer.updatePermissionsForOrganization(organization.id);
        }

        if (updateTags) {
            try {
                await TagHelper.updateOrganizations();
            } catch (e) {
                if (!isAbortedError(e) && !isCanceledError(e)) throw e;
            }
        }
        const struct = await AuthenticatedStructures.organization(organization);
        return new Response(struct);
    }

    /**
     * Only a platform responsibility can ask for a judicial record extract. The responsibilities an
     * organization defines itself live in its privateMeta, which the member portal never receives, so a
     * member could not be told that one of those asks them for one.
     *
     * Refused rather than dropped, so an administrator who sets an age hears that it would do nothing.
     */
    private assertNoJudicialRecordMinimumAge(
        responsibilities: PatchableArrayAutoEncoder<MemberResponsibility>,
    ) {
        const ages = [
            ...responsibilities.getPuts().map(({ put }) => put.judicialRecordMinimumAge),
            ...responsibilities.getPatches().map((patch) => patch.judicialRecordMinimumAge),
        ];

        if (ages.some((age) => age !== undefined && age !== null)) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Only platform responsibilities can require a judicial record extract',
                human: $t('%aAW'),
                field: 'judicialRecordMinimumAge',
                statusCode: 400,
            });
        }
    }

    /**
     * A custom PEPPOL endpoint id may only be set by full platform admins for now.
     */
    private requirePeppolPermission() {
        if (!Context.auth.hasPlatformFullAccess() && STAMHOOFD.userMode === 'platform') {
            throw new SimpleError({
                code: 'permission_denied',
                message: 'Only platform admins can set a custom PEPPOL endpoint id',
                human: $t('%Zcg'),
                field: 'customPeppolEndpointId',
            });
        }
    }

    /**
     * The rules of the platform only apply to its own types. An own type with the same name would avoid those rules.
     *
     * @param savedNames of the types before the change, by id: those don't have to be unique (anymore)
     */
    private validateEventTypes(
        organization: Organization,
        platform: PlatformStruct,
        savedNames: Map<string, string>,
    ) {
        const { eventTypes, platformEventTypes } = organization.meta;
        // A name without letters of our alphabet has no slug
        const getKey = (name: string) => Formatter.slug(name) || name.trim().toLowerCase();
        const platformNames =
            STAMHOOFD.userMode === 'platform'
                ? platform.config.eventTypes.map((t) => getKey(t.name))
                : [];

        for (const type of eventTypes) {
            type.name = type.name.trim();
            if (type.name.length === 0 || type.name.length > 100) {
                throw new SimpleError({
                    code: 'invalid_field',
                    field: 'name',
                    message: 'Invalid name for event type',
                    human: type.name
                        ? $t('Deze naam is te lang')
                        : $t('Vul een naam in voor dit type'),
                    statusCode: 400,
                });
            }
            const names = [
                ...platformNames,
                ...eventTypes.filter((t) => t !== type).map((t) => getKey(t.name)),
            ];
            if (type.name !== savedNames.get(type.id) && names.includes(getKey(type.name))) {
                throw new SimpleError({
                    code: 'invalid_field',
                    field: 'name',
                    message: 'Duplicate name for event type',
                    human: $t('Er bestaat al een type met deze naam. Kies een andere naam.'),
                    statusCode: 400,
                });
            }
        }

        if (STAMHOOFD.userMode === 'organization' && eventTypes.length === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'eventTypes',
                message: 'At least one event type is required',
                human: $t('Je hebt minstens één type nodig'),
                statusCode: 400,
            });
        }

        validateIcons([...eventTypes, ...platformEventTypes]);
        for (const { defaults } of [...eventTypes, ...platformEventTypes]) {
            validateAttendanceDaysBefore(
                defaults.attendanceDaysBefore,
                'defaults.attendanceDaysBefore',
            );
        }
    }

    async validateCompanies(
        organization: Organization,
        companies: PatchableArrayAutoEncoder<Company> | Company[],
    ) {
        if (isPatchableArray(companies)) {
            for (const patch of companies.getPatches()) {
                // Changed VAT number
                const original = organization.meta.companies.find((c) => c.id === patch.id);

                if (!original) {
                    throw new SimpleError({
                        code: 'not_found',
                        message: 'Company not found',
                        human: $t('%1cw'),
                    });
                }

                if (patch.customPeppolEndpointId !== undefined) {
                    this.requirePeppolPermission();
                }

                if (
                    patch.name === undefined &&
                    patch.address === undefined &&
                    patch.companyNumber === undefined &&
                    patch.VATNumber === undefined &&
                    patch.customPeppolEndpointId === undefined
                ) {
                    // Nothing to check again, such as when only the legal form changed
                    continue;
                }

                // Changed VAT number
                const prepatched = original.patch(patch);
                await ViesService.checkCompany(prepatched, patch, {
                    returnCacheWithoutChecking: false,
                    allowCompanyNumberWhenViesUnavailable: true,
                    convertVATNumberToCompanyNumberWhenNotLiable: true,
                });
            }

            let c = 0;
            for (const { put } of companies.getPuts()) {
                c++;

                if (organization.meta.companies.length + c > 5) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Too many companies',
                        human: $t('%Eb'),
                        field: 'companies',
                    });
                }

                if (put.customPeppolEndpointId) {
                    this.requirePeppolPermission();
                }

                await ViesService.checkCompany(put, null, {
                    alwaysValidatePeppolId: true,
                    returnCacheWithoutChecking: false,
                    allowCompanyNumberWhenViesUnavailable: true,
                    convertVATNumberToCompanyNumberWhenNotLiable: true,
                });
            }
        } else {
            if (companies.length > 5) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'Too many companies',
                    human: $t('%Eb'),
                    field: 'companies',
                });
            }

            for (const company of companies) {
                if (company.customPeppolEndpointId) {
                    this.requirePeppolPermission();
                }

                await ViesService.checkCompany(company, null, {
                    alwaysValidatePeppolId: true,
                    returnCacheWithoutChecking: false,
                    allowCompanyNumberWhenViesUnavailable: true,
                    convertVATNumberToCompanyNumberWhenNotLiable: true,
                });
            }
        }
    }
}
