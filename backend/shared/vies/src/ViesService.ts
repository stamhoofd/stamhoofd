import { logs, SeverityNumber } from '@opentelemetry/api';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import {
    errorDiagnostics,
    isSimpleError,
    isSimpleErrors,
    reportException,
    SimpleError,
} from '@stamhoofd/common-errors';
import { ViesCachedResult } from '@stamhoofd/models/models/ViesCachedResult.js';
import type { Company } from '@stamhoofd/structures';
import { PeppolScheme } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import jsvat from 'jsvat-next';
import { PeppolDirectoryService } from './PeppolDirectoryService.js';
import { ViesApi } from './ViesApi.js';

const logger = logs.getLogger('@stamhoofd/vies');

// After this, we try to refresh a cached result, but keep using it when VIES is unavailable
const RefreshAfterMonths = 3;

// After this, a cached result is no longer used when VIES is unavailable
const ExpireAfterMonths = 8;

function monthsAgo(months: number): Date {
    const date = new Date();
    const day = date.getDate();

    // Stay in the target month when it is shorter (31 October minus 8 months is 28 February, not 3 March)
    date.setDate(1);
    date.setMonth(date.getMonth() - months);
    const lastDayOfMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(day, lastDayOfMonth));
    return date;
}

function isSameNumber(a: string, b: string) {
    const clean = (number: string) => number.replace(/[^a-z0-9]/gi, '').toUpperCase();
    return clean(a) === clean(b);
}

export class ViesServiceStatic {
    /**
     * Validate a company.
     *
     * If validating a company before a patch is applied, also send the patch (make sure company is already patched with that patch).
     * This will also apply small corrections to the patch itself, so it is safe to apply later.
     *
     * @param allowUnverified For billing details that somebody edits: when VIES is unavailable, a company number
     * without a recent answer can still be saved. Also asks VIES again when it said earlier that the company is not
     * liable for VAT.
     * @param savedCompany The company before the changes, to keep its VAT number when VIES is unavailable
     */
    async checkCompany(
        company: Company,
        patch: AutoEncoderPatchType<Company> | null = null,
        {
            forceValidation = false,
            allowUnverified = false,
            savedCompany = null,
        }: {
            forceValidation?: boolean;
            allowUnverified?: boolean;
            savedCompany?: Company | null;
        } = {},
    ) {
        // Validate the custom PEPPOL endpoint id, but only when it actually changed.
        // In a patch, `customPeppolEndpointId` is undefined unless the client changed it;
        // for a full company it is always set (null or a value), so we validate a set value.
        if (
            (forceValidation || (patch && patch.customPeppolEndpointId !== undefined)) &&
            company.customPeppolEndpointId
        ) {
            const endpointId = company.customPeppolEndpointId;

            // A KBO (0208) endpoint id is the Belgian enterprise number, so it must belong to a
            // Belgian company and be identical to this company's own company number.
            if (endpointId.schemeID === (PeppolScheme.KBO as string)) {
                if (company.address?.country !== Country.Belgium) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'A KBO PEPPOL id can only be used for a Belgian company',
                        human: $t('%Zck'),
                        field: 'customPeppolEndpointId',
                    });
                }

                const companyPeppolId = company.peppolCompanyId;
                if (
                    !companyPeppolId ||
                    endpointId.id.replace(/\D+/g, '') !== companyPeppolId.id.replace(/\D+/g, '')
                ) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'A KBO PEPPOL id must match the company number',
                        human: $t('%ZcZ'),
                        field: 'customPeppolEndpointId',
                    });
                }
            }

            // validate() fills in the server-controlled entityName from the PEPPOL directory.
            await PeppolDirectoryService.validate(endpointId);

            // Write the validated endpoint id back as a full replacement so any client-supplied
            // entityName is discarded: entityName can only ever be set by the server.
            if (patch) {
                patch.customPeppolEndpointId = endpointId;
            }
            company.customPeppolEndpointId = endpointId;
        }

        if (!company.address) {
            // Not allowed to set
            if (patch) {
                patch.companyNumber = null;
                patch.VATNumber = null;
            }
            company.companyNumber = null;
            company.VATNumber = null;
            return;
        }

        if (company.name.length < 3 || company.name.toLowerCase() === 'vzw') {
            throw new SimpleError({
                code: 'invalid_company_name',
                message: 'Company name is too short',
                human: $t('%1LF'),
                field: 'companyName',
            });
        }

        if (company.VATNumber !== null) {
            // Changed VAT number
            const VATNumber = await this.checkVATNumber(
                company.address.country,
                company.VATNumber,
                { savedVATNumber: savedCompany?.VATNumber },
            );

            if (patch) {
                patch.VATNumber = VATNumber;
            }
            company.VATNumber = VATNumber;

            if (company.address.country === Country.Belgium) {
                if (patch) {
                    patch.companyNumber = VATNumber.substring(2);
                }
                company.companyNumber = VATNumber.substring(2);
            }
        }

        if (company.companyNumber) {
            if (company.VATNumber !== null && company.address.country === Country.Belgium) {
                // Already validated
            } else {
                // Need to validate
                const result = await this.checkCompanyNumber(
                    company.address.country,
                    company.companyNumber,
                    { allowUnverified, savedVATNumber: savedCompany?.VATNumber },
                );
                if (patch) {
                    patch.companyNumber = result.companyNumber;
                }
                company.companyNumber = result.companyNumber;

                if (result.VATNumber !== undefined) {
                    if (patch) {
                        patch.VATNumber = result.VATNumber;
                    }
                    company.VATNumber = result.VATNumber;
                }
            }
        }
    }

    async checkCompanyNumber(
        country: Country,
        companyNumber: string,
        {
            allowUnverified = false,
            savedVATNumber = null,
        }: { allowUnverified?: boolean; savedVATNumber?: string | null } = {},
    ): Promise<{ companyNumber: string | null; VATNumber?: string | null }> {
        if (country !== Country.Belgium) {
            // Not supported
            return {
                companyNumber,
            };
        }

        // In Belgium, the company number syntax is the same as VAT number
        let correctedVATNumber = companyNumber;

        // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
        if (companyNumber.length > 2 && companyNumber.substr(0, 2).toUpperCase() !== country) {
            // Add required country in VAT number
            correctedVATNumber = country + companyNumber;
        }

        const result = jsvat.checkVAT(correctedVATNumber, [jsvat.belgium]);

        if (!result.isValid) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Ongeldig ondernemingsnummer: ' + companyNumber,
                field: 'companyNumber',
            });
        }

        // If this is a valid VAT number, we can assume it's a valid company number
        try {
            const corrected = await this.checkVATNumber(Country.Belgium, correctedVATNumber, {
                returnCachedInvalidWithoutChecking: !allowUnverified,
                savedVATNumber,
            });

            // this is a VAT number, not a company number
            return {
                companyNumber: corrected.substring(2),
                VATNumber: corrected,
            };
        } catch (e) {
            if ((isSimpleError(e) || isSimpleErrors(e)) && e.hasCode('invalid_field')) {
                // Ignore: normal that it is not a valid VAT number
            } else if (
                allowUnverified &&
                (isSimpleError(e) || isSimpleErrors(e)) &&
                e.hasCode('service_unavailable')
            ) {
                // No recent answer: we don't know whether it is a VAT number
            } else {
                // Other errors should be thrown
                throw e;
            }
        }

        return {
            companyNumber: result.value?.substring(2) ?? companyNumber,

            // VATNumber should always be set to null if it is not a valid VAT number
            VATNumber: null,
        };
    }

    /**
     * @param returnCachedInvalidWithoutChecking Don't ask VIES again when it recently said that the number is not valid
     * @param savedVATNumber When VIES is unavailable, this number stays valid
     */
    async checkVATNumber(
        country: Country,
        vatNumber: string,
        {
            returnCachedInvalidWithoutChecking = false,
            savedVATNumber = null,
        }: { returnCachedInvalidWithoutChecking?: boolean; savedVATNumber?: string | null } = {},
    ): Promise<string> {
        const result = jsvat.checkVAT(
            vatNumber,
            country === Country.Belgium ? [jsvat.belgium] : [jsvat.netherlands],
        );

        if (!result.isValid) {
            throw new SimpleError({
                code: 'invalid_field',
                message: $t('%1To', { number: vatNumber }),
                field: 'VATNumber',
            });
        }

        const formatted = result.value ?? vatNumber;

        if (STAMHOOFD.environment === 'development' && formatted === 'NL301828519B01') {
            return formatted;
        }

        try {
            if (
                !(await this.isVATNumberValid(country, formatted, {
                    returnCachedInvalidWithoutChecking,
                    assumeValidWhenUnavailable:
                        !!savedVATNumber && isSameNumber(savedVATNumber, formatted),
                }))
            ) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: $t('%1TG', { 'vat-number': formatted }),
                    field: 'VATNumber',
                });
            }
        } catch (e) {
            if (isSimpleError(e) || isSimpleErrors(e)) {
                throw e;
            }
            // Unavailable: ignore for now
            void reportException({
                error: e,
                boundary: 'backend.vies.validate_vat',
                logger,
                body: 'VIES error',
                attributes: { errorType: errorDiagnostics(e).errorType },
            });
            throw new SimpleError({
                code: 'service_unavailable',
                message: $t('%1Sf'),
                field: 'VATNumber',
            });
        }

        return formatted;
    }

    private async isVATNumberValid(
        country: Country,
        VATNumber: string,
        {
            returnCachedInvalidWithoutChecking,
            assumeValidWhenUnavailable,
        }: { returnCachedInvalidWithoutChecking: boolean; assumeValidWhenUnavailable: boolean },
    ): Promise<boolean> {
        const cached = await ViesCachedResult.getByID(VATNumber);

        // After an invalid result, the company can have become liable for VAT
        if (
            cached &&
            (cached.result || returnCachedInvalidWithoutChecking) &&
            cached.checkedAt >= monthsAgo(RefreshAfterMonths)
        ) {
            return cached.result;
        }

        let result: boolean;
        try {
            result = await ViesApi.checkVATNumber(country, VATNumber);
        } catch (error) {
            const cachedResult =
                cached && cached.checkedAt >= monthsAgo(ExpireAfterMonths) ? cached.result : null;
            const fallback = assumeValidWhenUnavailable ? true : cachedResult;
            if (fallback !== null) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'VIES error',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
                return fallback;
            }
            throw error;
        }

        await ViesCachedResult.saveResult(VATNumber, result, new Date());
        return result;
    }
}

export const ViesService = new ViesServiceStatic();
