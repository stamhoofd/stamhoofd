#!/usr/bin/env node
import { loadApplication } from '@stamhoofd/node-application';
import { runDevelopment } from '../dist/index.js';

await runDevelopment(await loadApplication(process.argv[2]));
