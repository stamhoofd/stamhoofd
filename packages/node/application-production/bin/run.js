#!/usr/bin/env node
import { runProductionCommand } from '../dist/index.js';

// The SDK needs generated JS positions for the release maps uploaded to Better Stack.
if (process.env.STAM_ERRORS_ENABLED === '1' && process.env.STAM_ERRORS_DSN) {
    process.setSourceMapsEnabled(false);
}

await runProductionCommand();
