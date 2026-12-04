#!/usr/bin/env node
import { runApplicationCommand } from '@stamhoofd/node-application';
import { runDevelopment } from '../dist/index.js';

await runApplicationCommand(runDevelopment);
