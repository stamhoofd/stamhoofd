import { onBeforeUnmount, onMounted, ref } from 'vue';

function hasFiles(event: DragEvent) {
    return event.dataTransfer?.types.includes('Files') ?? false;
}

/**
 * Lets the user drop files on an element: `v-on="dropHandlers"`, and use `dragging` to light it up.
 */
export function useFileDrop(onDrop: (files: File[]) => void) {
    // dragenter and dragleave also fire when moving over child elements, so count them
    let dragDepth = 0;
    const dragging = ref(false);

    const dropHandlers = {
        dragenter: (event: DragEvent) => {
            // Not for text or a link
            if (!hasFiles(event)) {
                return;
            }
            event.preventDefault();
            dragDepth += 1;
            dragging.value = true;
        },
        dragover: (event: DragEvent) => {
            if (hasFiles(event)) {
                event.preventDefault();
            }
        },
        dragleave: () => {
            dragDepth = Math.max(0, dragDepth - 1);
            if (dragDepth === 0) {
                dragging.value = false;
            }
        },
        drop: (event: DragEvent) => {
            if (!hasFiles(event)) {
                return;
            }
            event.preventDefault();
            dragDepth = 0;
            dragging.value = false;

            const files = [...event.dataTransfer!.files];
            if (files.length) {
                onDrop(files);
            }
        },
    };

    // The browser opens a file that is dropped next to the element, and the user would lose the form
    const listeners = new AbortController();
    const ignoreFile = (event: DragEvent) => {
        if (event.defaultPrevented || !hasFiles(event)) {
            return;
        }
        event.preventDefault();
        event.dataTransfer!.dropEffect = 'none';
    };
    onMounted(() => {
        window.addEventListener('dragover', ignoreFile, { signal: listeners.signal });
        window.addEventListener('drop', ignoreFile, { signal: listeners.signal });
    });
    onBeforeUnmount(() => listeners.abort());

    return { dragging, dropHandlers };
}
