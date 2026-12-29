import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createChainServer } from '../src/evm/server.js';

test('unknown chain fails closed', () => {
  assert.throws(() => createChainServer('https://example.com'), /Unknown chain/);
});
const profiles = {
  eth: [1, 'eth'],
  polygon: [137, 'polygon'],
  bsc: [56, 'bnb'],
  arbitrum: [42161, 'arbitrum'],
};
const address = '0x' + 'ab'.repeat(20);
const hash = '0x' + 'cd'.repeat(32);
const pad = (s) => s.slice(2).toLowerCase().padStart(64, '0');
const one = '0x' + pad('0x1');
const receipt = { transactionHash: hash, blockNumber: '0x23', gasUsed: '0x5208', status: '0x1' };

function harness(prefix) {
  const [chainId, key] = profiles[prefix];
  const chain = {
    prefix,
    chainId,
    url: 'https://onfinality.io/en/networks/' + key,
    endpoint: 'https://' + key + '.api.onfinality.io/public',
  };
  return async function setup(t, responses = []) {
    const calls = [];
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '1' });
    const server = createChainServer(prefix, async (url, options) => {
      const payload = JSON.parse(options.body);
      calls.push({ url, options, payload });
      const result = responses.shift();
      if (result instanceof Response) return result;
      return Response.json({ jsonrpc: '2.0', id: payload.id, result });
    });
    await server.connect(a);
    await client.connect(b);
    t.after(async () => {
      await client.close();
      await server.close();
    });
    return {
      chain,
      client,
      calls,
      async call(key, args = {}) {
        const result = await client.callTool({ name: chain.prefix + '_' + key, arguments: args });
        const data = JSON.parse(result.content[0].text);
        assert.equal(data.url, chain.url);
        assert.equal(data.chainId, chain.chainId);
        return { ...data, isError: Boolean(result.isError) };
      },
    };
  };
}
for (const prefix of Object.keys(profiles)) {
  const setup = harness(prefix);
  test(prefix + ' exposes seven read-only tools and local metadata', async (t) => {
    const { chain, client, call, calls } = await setup(t);

    const discovered = (await client.listTools()).tools;
    assert.equal(discovered.length, 7);
    assert(discovered.every((x) => x.name.startsWith(prefix + '_')));
    assert(discovered.every((x) => x.annotations.readOnlyHint));
    assert.equal((await call('network')).endpoint, chain.endpoint);
    assert.equal(calls.length, 0);
  });

  test(prefix + ' fixed RPC methods, exact amounts and missing transactions', async (t) => {
    const { chain, call, calls } = await setup(t, ['0xde0b6b3a7640001', '0x3b9aca00', '0x10', receipt, null]);
    assert.equal((await call('balance', { address })).balance, '1.000000000000000001');
    assert.equal((await call('gas_price')).gwei, '1');
    assert.equal((await call('latest_block')).height, '16');
    assert.equal((await call('receipt', { hash })).status, 'success');
    assert.equal((await call('receipt', { hash })).status, 'pending_or_unknown');
    assert.deepEqual(
      calls.map((x) => x.payload.method),
      [
        'eth_getBalance',
        'eth_gasPrice',
        'eth_blockNumber',
        'eth_getTransactionReceipt',
        'eth_getTransactionReceipt',
      ]
    );
    assert(calls.every((c) => c.url === chain.endpoint && c.options.redirect === 'error'));
  });

  test(prefix + ' invalid inputs never reach the network', async (t) => {
    const { call, calls } = await setup(t);
    for (const [name, args] of [
      ['balance', { address: hash }],
      ['receipt', { hash: address }],
      ['balance', { address, url: 'https://example.com' }],
      ['latest_block', { method: 'other' }],
      ['unknown', {}],
      ['balance', { address: address + '!' }],
    ]) {
      assert((await call(name, args)).isError);
    }
    assert.equal(calls.length, 0);
  });

  test(prefix + ' malformed data, upstream errors and throttling', async (t) => {
    const { call, calls } = await setup(t, ['oops', new Response('private', { status: 429 })]);
    assert((await call('latest_block')).isError);
    const limited = await call('gas_price');
    assert.match(limited.error, /rate limit/);
    assert(!JSON.stringify(limited).includes('private'));
    assert((await call('gas_price')).isError);
    assert.equal(calls.length, 2);
  });
}

{
  const setup = harness('eth');

  test('EIP-1559 history preserves the next-block fee', async (t) => {
    const { call, calls } = await setup(t, [
      { oldestBlock: '0x3', baseFeePerGas: Array(6).fill('0xa'), reward: Array(5).fill(['0x1']) },
    ]);
    const data = await call('fee_history');
    assert.equal(data.nextBaseFeeWei, '10');
    assert.equal(data.blocks.at(-1).height, '7');
    assert.equal(data.blocks[0].medianTipWei, '1');
    assert.deepEqual(calls[0].payload.params, ['0x5', 'latest', [50]]);
  });
  test('offline fee cap is exact', async (t) => {
    const { call, calls } = await setup(t);
    assert.equal(
      (await call('fee_budget', { gasLimit: '21000', maxFeePerGasWei: '30000000000' })).maximumEth,
      '0.00063'
    );
    assert((await call('fee_budget', { gasLimit: '1.2', maxFeePerGasWei: '1' })).isError);
    assert.equal(calls.length, 0);
  });
}

{
  const setup = harness('polygon');

  test('decode both standard event layouts and skip malformed logs', async (t) => {
    const topics = [
      '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
      one,
      '0x' + pad(address),
    ];
    const logs = [
      { address, topics, data: one },
      { address, topics: [...topics, one], data: '0x' },
      { address, topics, data: '0x' },
    ];
    const { call } = await setup(t, [{ ...receipt, logs }]);
    const data = await call('transfers', { hash });
    assert.equal(data.skipped, 1);
    assert.equal(data.transfers[0].rawAmount, '1');
    assert.equal(data.transfers[1].tokenId, '1');
    assert.equal(data.transfers[0].to, address);
  });
  test('ownerOf encodes token ID and rejects overflow', async (t) => {
    const { call, calls } = await setup(t, ['0x' + pad(address)]);
    assert((await call('nft_owner', { contract: address, tokenId: String(2n ** 256n) })).isError);
    assert.equal((await call('nft_owner', { contract: address, tokenId: '1' })).owner, address);
    assert.equal(calls[0].payload.params[0].data, '0x6352211e' + pad('0x1'));
  });
}

{
  const setup = harness('bsc');

  test('BEP-20 balanceOf encoding', async (t) => {
    const { call, calls } = await setup(t, [one]);
    assert.equal((await call('bep20_balance', { token: address, owner: address })).rawBalance, '1');
    assert.deepEqual(calls[0].payload.params, [{ to: address, data: '0x70a08231' + pad(address) }, 'latest']);
  });
  test('allowance uses owner then spender and detects max uint256', async (t) => {
    const spender = '0x' + 'ff'.repeat(20);
    const { call, calls } = await setup(t, ['0x' + 'f'.repeat(64), '0x']);
    const args = { owner: address, token: address, spender };
    assert.equal((await call('bep20_allowance', args)).isMaxUint256, true);
    assert.equal(calls[0].payload.params[0].data, '0xdd62ed3e' + pad(address) + pad(spender));
    assert((await call('bep20_allowance', args)).isError);
  });
}

{
  const setup = harness('arbitrum');

  test('L1 is already included in total gas, unknown data stays unknown', async (t) => {
    const tx = { ...receipt, gasUsed: '0xa', effectiveGasPrice: '0x5' };
    const { call } = await setup(t, [{ ...tx, gasUsedForL1: '0x3' }, tx, { ...tx, gasUsedForL1: '0xb' }]);
    const data = await call('fee_breakdown', { hash });
    assert.equal(data.totalWei, '50');
    assert.equal(data.l1DataWei, '15');
    assert.equal(data.l2ExecutionWei, '35');
    assert.equal((await call('fee_breakdown', { hash })).splitAvailable, false);
    assert((await call('fee_breakdown', { hash })).isError);
  });
  test('query exact L2 block and preserve missing L1 context', async (t) => {
    const { call, calls } = await setup(t, [{ number: '0xf', timestamp: '0xff' }]);
    const block = await call('block_context', { height: '15' });
    assert.equal(block.l1BlockNumber, null);
    assert.deepEqual(calls[0].payload.params, ['0xf', false]);
  });
}

test('combined EVM toolkit exposes all 28 tools and routes each chain independently', async t => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'combined-test', version: '1' });
  const urls = [];
  const server = createChainServer('all', async (url, options) => {
    urls.push(url);
    return Response.json({ jsonrpc: '2.0', id: JSON.parse(options.body).id, result: '0x10' });
  });
  await server.connect(a);
  await client.connect(b);
  t.after(async () => { await client.close(); await server.close(); });
  const { tools } = await client.listTools();
  assert.equal(new Set(tools.map(tool => tool.name)).size, 28);
  for (const [prefix, [id, key]] of Object.entries(profiles)) {
    const reply = await client.callTool({ name: prefix + '_latest_block', arguments: {} });
    assert.equal(JSON.parse(reply.content[0].text).chainId, id);
    assert.equal(urls.at(-1), 'https://' + key + '.api.onfinality.io/public');
  }
  assert((await client.callTool({ name: 'unknown', arguments: {} })).isError);
  assert.equal(urls.length, 4);
});
