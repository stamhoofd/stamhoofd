import { reportBrowserException } from '#errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { useContext } from '#hooks/useContext.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { CountResponse } from '@stamhoofd/structures';

export function useChargeCount(path: string) {
    const context = useContext();
    const owner = useRequestOwner();

    const count = async (filter: StamhoofdFilter): Promise<number | null> => {
        Request.cancelAll(owner);

        try {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path,
                query: {
                    filter: JSON.stringify(filter),
                },
                decoder: CountResponse as Decoder<CountResponse>,
                owner,
            });

            return response.data.count;
        } catch (error) {
            reportBrowserException('browser.components.use_charge_count', error);
            console.error(error);
        }

        return null;
    };

    return {
        count,
    };
}
