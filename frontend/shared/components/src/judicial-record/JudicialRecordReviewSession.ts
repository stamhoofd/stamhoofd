import { nextTick } from 'vue';

/**
 * Follows a reviewer who goes from one extract to the next, to reload the list once they are back in it. Not
 * earlier: the list holds the order in which the next extract is found, and a reload drops the decided ones.
 */
export class JudicialRecordReviewSession {
    private openViews = 0;
    private hasChanges = false;

    constructor(private readonly onFinished: () => void) {}

    open() {
        this.openViews++;
    }

    changed() {
        this.hasChanges = true;
    }

    close() {
        this.openViews--;

        // The next extract replaces the current one in the same update
        nextTick(() => {
            if (this.openViews === 0 && this.hasChanges) {
                this.hasChanges = false;
                this.onFinished();
            }
        }).catch(console.error);
    }
}
