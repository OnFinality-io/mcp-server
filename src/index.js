#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.js';
import { createChainServer } from './evm/server.js';

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--chain')) {
  throw Error('Usage: node src/index.js [--chain all|eth|polygon|bsc|arbitrum]');
}
const server = args.length ? createChainServer(args[1]) : createServer();
await server.connect(new StdioServerTransport());
