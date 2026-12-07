import { writeSync } from 'node:fs';
import { setExceptionReporter } from '@stamhoofd/common-errors';

// Record which boundary captured the exception without serializing the error.
setExceptionReporter((boundary) => {
    writeSync(3, boundary);
});
