import { AutoEncoder, BooleanDecoder, field, IntegerDecoder } from '@stamhoofd/common-encoding';

/**
 * What the Belcotax API still has to receive for the documents of one fiscal template
 */
export class BelcotaxTemplateStatus extends AutoEncoder {
    /**
     * Documents whose fiche in Belcotax differs from what it should be, including cancellations
     */
    @field({ decoder: IntegerDecoder })
    pendingCount = 0;

    /**
     * Pending documents that cannot be sent because they are incomplete
     */
    @field({ decoder: IntegerDecoder })
    problemCount = 0;

    /**
     * Whether the connection that sends this template is missing or expired. Null when it is not known.
     */
    @field({ decoder: BooleanDecoder, nullable: true })
    connectionProblem: boolean | null = null;
}
