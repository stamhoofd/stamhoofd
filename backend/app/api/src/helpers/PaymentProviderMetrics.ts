import {
    paymentProviderHttpOutcome,
    paymentProviderTransportOutcome,
    startPaymentProviderRequest,
} from '@stamhoofd/models/helpers/paymentProviderRequest.js';
import axios from 'axios';

/**
 * Time one SDK or Axios call without reading the request URL or response body.
 * SDKs resolve at response headers; Axios can also include body transfer time.
 * Preserve the original response or error, including rejected HTTP statuses.
 */
export async function measurePaymentProviderRequest<
    T extends { status: number } | { getStatusCode(): number },
>(provider: 'buckaroo' | 'mollie' | 'stripe', request: () => Promise<T>): Promise<T> {
    const finish = startPaymentProviderRequest(provider);
    if (!finish) return request();

    try {
        const response = await request();
        const status = 'getStatusCode' in response ? response.getStatusCode() : response.status;
        finish(paymentProviderHttpOutcome(status));
        return response;
    } catch (error) {
        const axiosError = axios.isAxiosError(error);
        if (axiosError && error.response) {
            finish(paymentProviderHttpOutcome(error.response.status));
        } else if (!axiosError || error.request) {
            finish(paymentProviderTransportOutcome(error));
        }
        throw error;
    }
}
