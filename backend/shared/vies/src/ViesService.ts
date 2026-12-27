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

export class ViesServiceStatic {
    /**
     * Validate a company.
     *
     * If validating a company before a patch is applied, also send the patch (make sure company is already patched with that patch).
     * This will also apply small corrections to the patch itself, so it is safe to apply later.
     *
     * @param alwaysValidatePeppolId Also validate the custom PEPPOL id when it didn't change in the patch, or without patch
     * @param returnCacheWithoutChecking Use a recent answer of VIES without asking it again, because VIES is often
     * unavailable. Disable this when somebody edits the company, because the answer can have changed.
     * @param allowCompanyNumberWhenViesUnavailable Don't throw for a company number when VIES is unavailable and we don't
     * have a recent answer, but keep it without VAT number
     * @param convertVATNumberToCompanyNumberWhenNotLiable When the company is not liable for VAT, save the VAT number as a
     * company number without VAT number, instead of throwing. Only for Belgium, where both are the same number. Don't use
     * this when the VAT is reverse charged, because that needs a VAT number.
     */
    async checkCompany(
        company: Company,
        patch: AutoEncoderPatchType<Company> | null = null,
        {
            alwaysValidatePeppolId = false,
            returnCacheWithoutChecking = true,
            allowCompanyNumberWhenViesUnavailable = false,
            convertVATNumberToCompanyNumberWhenNotLiable = false,
        }: {
            alwaysValidatePeppolId?: boolean;
            returnCacheWithoutChecking?: boolean;
            allowCompanyNumberWhenViesUnavailable?: boolean;
            convertVATNumberToCompanyNumberWhenNotLiable?: boolean;
        } = {},
    ) {
        // Validate the custom PEPPOL endpoint id, but only when it actually changed.
        // In a patch, `customPeppolEndpointId` is undefined unless the client changed it;
        // for a full company it is always set (null or a value), so we validate a set value.
        if (
            (alwaysValidatePeppolId || (patch && patch.customPeppolEndpointId !== undefined)) &&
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

        if (
            convertVATNumberToCompanyNumberWhenNotLiable &&
            company.VATNumber !== null &&
            company.address.country === Country.Belgium
        ) {
            // This still throws when VIES is unavailable and we don't have a recent answer
            const result = await this.checkCompanyNumber(
                Country.Belgium,
                this.formatVATNumber(Country.Belgium, company.VATNumber),
                { returnCacheWithoutChecking },
            );
            this.setCompanyNumbers(company, patch, result);
            return;
        }

        if (company.VATNumber !== null) {
            // Changed VAT number
            const VATNumber = await this.checkVATNumber(
                company.address.country,
                company.VATNumber,
                { returnCacheWithoutChecking },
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
                    { returnCacheWithoutChecking, allowCompanyNumberWhenViesUnavailable },
                );
                this.setCompanyNumbers(company, patch, result);
            }
        }
    }

    private setCompanyNumbers(
        company: Company,
        patch: AutoEncoderPatchType<Company> | null,
        { companyNumber, VATNumber }: { companyNumber: string | null; VATNumber?: string | null },
    ) {
        if (patch) {
            patch.companyNumber = companyNumber;
        }
        company.companyNumber = companyNumber;

        if (VATNumber !== undefined) {
            if (patch) {
                patch.VATNumber = VATNumber;
            }
            company.VATNumber = VATNumber;
        }
    }

    async checkCompanyNumber(
        country: Country,
        companyNumber: string,
        {
            returnCacheWithoutChecking = true,
            allowCompanyNumberWhenViesUnavailable = false,
        }: {
            returnCacheWithoutChecking?: boolean;
            allowCompanyNumberWhenViesUnavailable?: boolean;
        } = {},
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
                returnCacheWithoutChecking,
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
                allowCompanyNumberWhenViesUnavailable &&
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
     * Throws when the number has a typo. Doesn't check whether the number exists.
     */
    private formatVATNumber(country: Country, vatNumber: string): string {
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

        return result.value ?? vatNumber;
    }

    async checkVATNumber(
        country: Country,
        vatNumber: string,
        { returnCacheWithoutChecking = true }: { returnCacheWithoutChecking?: boolean } = {},
    ): Promise<string> {
        const formatted = this.formatVATNumber(country, vatNumber);

        if (STAMHOOFD.environment === 'development' && formatted === 'NL301828519B01') {
            return formatted;
        }

        try {
            if (
                !(await this.isVATNumberValid(country, formatted, {
                    returnCacheWithoutChecking,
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
        { returnCacheWithoutChecking }: { returnCacheWithoutChecking: boolean },
    ): Promise<boolean> {
        const cached = await ViesCachedResult.getByID(VATNumber);

        if (
            returnCacheWithoutChecking &&
            cached &&
            cached.checkedAt >= monthsAgo(RefreshAfterMonths)
        ) {
            return cached.result;
        }

        let result: boolean;
        try {
            result = await ViesApi.checkVATNumber(country, VATNumber);
        } catch (error) {
            const useCachedResult = cached && cached.checkedAt >= monthsAgo(ExpireAfterMonths);
            if (useCachedResult) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'VIES error',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
                return cached.result;
            }
            throw error;
        }

        await ViesCachedResult.saveResult(VATNumber, result, new Date());
        return result;
    }
}

export const ViesService = new ViesServiceStatic();
