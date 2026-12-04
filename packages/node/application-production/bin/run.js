#!/usr/bin/env node
import { loadApplication } from '@stamhoofd/node-application';
import { runProduction } from '../dist/index.js';

await runProduction(await loadApplication(process.argv[2]));
