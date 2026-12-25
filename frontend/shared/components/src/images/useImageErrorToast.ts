import type { ErrorBox } from '#errors/ErrorBox.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { Ref } from 'vue';
import { watch } from 'vue';

/** For an image input without room for an error, such as a button */
export function useImageErrorToast(errorBox: Ref<ErrorBox | null>) {
    watch(errorBox, (box) => {
        if (box) {
            Toast.fromError(box.errors).setHide(null).show();
        }
    });
}
