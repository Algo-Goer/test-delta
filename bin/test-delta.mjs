#!/usr/bin/env node
import { main } from '../test-delta.mjs';
process.exitCode = main(process.argv.slice(2));
