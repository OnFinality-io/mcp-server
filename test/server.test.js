import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../src/server.js';
import { getHeight, reader, rpcUrl } from '../src/networks.js';

const eth = { key: 'eth', isPublic: true, services: ['api'], isMainNet: true, protocolKey: 'ethereum', displayName: 'Ethereum' };
const rows = [eth, { ...eth, key: 'internal', isPublic: false }, { ...eth, key: 'node', services: ['node'] },
  { ...eth, key: 'untrusted.example' }];

async function setup(t, request) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer(request);
  const client = new Client({ name: 'test', version: '1' });
  await server.connect(a);
  await client.connect(b);
  t.after(async () => { await client.close(); await server.close(); });
  return { client, call: async (name, args = {}) => {
    const response = await client.callTool({ name, arguments: args });
    return { isError: response.isError, ...JSON.parse(response.content[0].text) };
  }};
}

test('MCP discovery, catalog filtering, caching and all six tools', async t => {
  const requests = [];
  const { client, call } = await setup(t, async (url, options) => {
    requests.push({ url, options });
    return Response.json(options.method ? { result: '0x2a' } : rows);
  });
  const { tools } = await client.listTools();
  assert.equal(tools.length, 6);
  assert(tools.every(t => t.annotations.readOnlyHint));
  assert.equal((await call('get_pricing')).currency, 'USD');
  assert.equal(requests.length, 0);
  const args = { network: 'eth' };
  const [list, info] = await Promise.all([call('list_networks'), call('get_network_info', args)]);
  assert.deepEqual(list.networks.map(n => n.network), ['eth']);
  assert.equal(info.environment, 'mainnet');
  assert.equal((await call('get_rpc_endpoint', args)).endpoint, 'https://eth.api.onfinality.io/public');
  assert((await call('get_rpc_methods', args)).methods.includes('eth_chainId'));
  assert.equal((await call('get_latest_block', args)).height, '42');
  assert.equal(requests.length, 2);
  assert.equal(requests[1].options.redirect, 'error');
  assert.equal(JSON.parse(requests[1].options.body).method, 'eth_blockNumber');
});

test('reject arbitrary endpoints, extra arguments and nonpublic keys', async t => {
  const urls = [];
  const { call } = await setup(t, async url => { urls.push(url); return Response.json(rows); });
  for (const args of [{}, { network: 'https://example.org' }, { network: 'eth', method: 'send' }, { network: 1 }]) {
    assert((await call('get_latest_block', args)).isError);
  }
  assert.equal(urls.length, 0);
  assert((await call('get_latest_block', { network: 'internal' })).isError);
  assert.deepEqual(urls, ['https://api.onfinality.io/api/v1/public/network-specs']);
});

test('recover from catalog failures and redact upstream errors', async t => {
  const replies = [new Response('private', { status: 503 }), Response.json(rows),
    new Response('private', { status: 429 }), Response.json({ result: -1 }), Response.json({ error: 'private' })];
  const { call } = await setup(t, async () => replies.shift());
  for (let i = 0; i < 4; i++) {
    const data = await call('get_latest_block', { network: 'eth' });
    assert(data.isError);
    assert(!JSON.stringify(data).includes('private'));
    if (i === 1) assert.match(data.error, /rate limit/);
  }
  assert.equal(replies.length, 0);
});

for (const [network, protocol, payload, height] of [
  ['aptos', 'ethereum', { block_height: '15' }, '15'],
  ['polkadot', 'substrate', { result: { number: '0xff' } }, '255'],
  ['solana', 'solana', { result: 98 }, '98'],
  ['sui', 'sui', { result: '9007199254740993' }, '9007199254740993'],
  ['ton', 'ton', { result: { last: { seqno: 42 } } }, '42'],
  ['bitcoin', 'bitcoin', { result: 0 }, '0'],
]) {
  test(network + ' height', async () => {
    const result = await getHeight(async () => Response.json(payload), rpcUrl(network), reader({ network, protocol }));
    assert.equal(result, height);
  });
}

test('special public RPC paths', () => {
  assert.equal(rpcUrl('avalanche'), 'https://avalanche.api.onfinality.io/public/ext/bc/C/rpc');
  assert.equal(rpcUrl('hyperliquid'), 'https://hyperliquid.api.onfinality.io/evm/public');
  assert.equal(rpcUrl('aptos'), 'https://aptos.api.onfinality.io/v1/public');
});
