import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';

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
     * What is missing in the answers of the template, such as the contact person. Until it is fixed, none of its
     * documents can be sent, but they are not counted in problemCount: the documents themselves are complete.
     */
    @field({ decoder: new ArrayDecoder(StringDecoder) })
    templateIssues: string[] = [];

    /**
     * Whether the connection that sends this template is missing or expired
     */
    @field({ decoder: BooleanDecoder, nullable: true })
    connectionProblem: boolean | null = null;

    /**
     * Belcotax is still checking a bulk of the connection that sends this template, so nothing can be sent now
     */
    @field({ decoder: BooleanDecoder })
    submissionInProgress = false;
}
