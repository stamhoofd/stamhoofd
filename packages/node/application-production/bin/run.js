#!/usr/bin/env node
import { runApplicationCommand } from '@stamhoofd/node-application';
import { runProduction } from '../dist/index.js';

await runApplicationCommand(runProduction);
