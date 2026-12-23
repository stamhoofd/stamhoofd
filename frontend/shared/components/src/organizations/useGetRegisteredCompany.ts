import type { Decoder } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useContext } from '#hooks/useContext.ts';
import { RegisteredCompany } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';

export function useGetRegisteredCompany() {
    const context = useContext();
    const owner = useRequestOwner();

    /**
     * Look up a Belgian company in the company register (KBO). Every lookup is paid.
     *
     * Returns null when the number is invalid or does not exist, and undefined when the register is unavailable:
     * the register only helps to fill in data, so it should never block the user.
     */
    return async (number: string): Promise<RegisteredCompany | null | undefined> => {
        const companyNumber = RegisteredCompany.parseNumber(number);
        if (!companyNumber) {
            return null;
        }
        try {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: `/registered-companies/${companyNumber}`,
                decoder: RegisteredCompany as Decoder<RegisteredCompany>,
                owner,
                shouldRetry: false,
            });
            return response.data;
        } catch (e) {
            if ((isSimpleError(e) || isSimpleErrors(e)) && e.hasCode('company_not_found')) {
                return null;
            }
            console.error(e);
            return undefined;
        }
    };
}
