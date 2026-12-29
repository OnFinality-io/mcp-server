import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { networksUrl, rpcUrl } from '../networks.js';
import { makeRpc, quantity, receipt, units, word } from './rpc.js';
import { specialist as eth } from './eth.js';
import { specialist as polygon } from './polygon.js';
import { specialist as bsc } from './bsc.js';
import { specialist as arbitrum } from './arbitrum.js';

const profiles = new Map([
  ['eth', ['Ethereum', 1, 'ETH', 'https://etherscan.io', eth]],
  ['polygon', ['Polygon PoS', 137, 'POL', 'https://polygonscan.com', polygon]],
  ['bsc', ['BNB Smart Chain', 56, 'BNB', 'https://bscscan.com', bsc]],
  ['arbitrum', ['Arbitrum One', 42161, 'ETH', 'https://arbiscan.io', arbitrum]],
]);

function createProfile(prefix, request) {
  if (!profiles.has(prefix)) throw Error('Unknown chain. Use eth, polygon, bsc or arbitrum.');
  const [name, chainId, symbol, explorer, specialist] = profiles.get(prefix);
  const key = prefix === 'bsc' ? 'bnb' : prefix;
  const chain = {
    prefix,
    name,
    chainId,
    symbol,
    explorer,
    identifier: 'onfinality-' + prefix + '-mcp',
    endpoint: rpcUrl(key),
    url: networksUrl + '/' + key,
  };

  const common = {
    network: [
      'Show mainnet chain ID, currency, public RPC endpoint and block explorer.',
      {},
      async () => chain,
    ],
    balance: [
      'Read the latest native asset balance in base units and whole coins.',
      { address: 'address' },
      async (rpc, { address }) => {
        const wei = quantity(await rpc('eth_getBalance', [address, 'latest']));
        return { address, wei, balance: units(wei), currency: chain.symbol };
      },
    ],
    gas_price: [
      'Read the suggested gas price per unit in wei and gwei.',
      {},
      async (rpc) => {
        const wei = quantity(await rpc('eth_gasPrice'));
        return { wei, gwei: units(wei, 9) };
      },
    ],
    latest_block: [
      'Read the latest block height.',
      {},
      async (rpc) => ({
        height: quantity(await rpc('eth_blockNumber')),
      }),
    ],
    receipt: [
      'Check a transaction outcome, block and gas used. Missing receipts may still be pending.',
      { hash: 'hash' },
      async (rpc, { hash }) => {
        const r = await receipt(rpc, hash);
        if (!r) return { hash, status: 'pending_or_unknown' };
        const status =
          r.status == null
            ? 'unknown'
            : new Map([
                ['0x1', 'success'],
                ['0x0', 'reverted'],
              ]).get(r.status);
        if (typeof status !== 'string') throw Error('Invalid status');
        return {
          hash: word(r.transactionHash),
          status,
          block: quantity(r.blockNumber),
          gasUsed: quantity(r.gasUsed),
          explorerUrl: chain.explorer + '/tx/' + hash,
        };
      },
    ],
  };

  const patterns = {
    address: '^0x[0-9a-fA-F]{40}$',
    hash: '^0x[0-9a-fA-F]{64}$',
    integer: '^(0|[1-9][0-9]{0,77})$',
  };
  const definitions = new Map(
    Object.entries({ ...common, ...specialist }).map(([key, [description, fields, run]]) => {
      const name = chain.prefix + '_' + key;
      const properties = Object.fromEntries(
        Object.entries(fields).map(([field, type]) => [
          field,
          {
            type: 'string',
            pattern: patterns[type],
            description:
              type === 'integer'
                ? 'Unsigned decimal integer string'
                : type === 'hash'
                ? 'Transaction hash'
                : 'Public EVM address',
          },
        ])
      );
      const inputSchema = {
        type: 'object',
        properties,
        required: Object.keys(fields),
        additionalProperties: false,
      };
      return [
        name,
        {
          run,
          spec: {
            name,
            description: chain.name + ': ' + description,
            inputSchema,
            annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
          },
        },
      ];
    })
  );

  const tools = [...definitions.values()].map((d) => d.spec);
  function result(value, isError = false) {
    const data = { ...value, chainId: chain.chainId, url: chain.url };
    const text = JSON.stringify(data, (_, x) => (typeof x === 'bigint' ? x.toString() : x));
    return { content: [{ type: 'text', text }], isError };
  }

  const rpc = makeRpc(chain, request);
  async function call(params) {
    const definition = definitions.get(params.name);
    if (!definition) return result({ error: 'Unknown tool' }, true);
    const args = params.arguments ?? {};
    const { required, properties } = definition.spec.inputSchema;
    if (
      Object.keys(args).length !== required.length ||
      required.some(
        (k) =>
          !Object.hasOwn(args, k) ||
          typeof args[k] !== 'string' ||
          !new RegExp(properties[k].pattern).test(args[k]) ||
          (properties[k].pattern === patterns.integer && BigInt(args[k]) >= 2n ** 256n)
      )
    ) {
      return result({ error: 'Invalid arguments', required }, true);
    }
    try {
      return result(await definition.run(rpc, args));
    } catch (error) {
      if (error.status === 429 || error.message === 'rate-limit')
        return result({ error: 'Public RPC rate limit reached. Retry later.' }, true);
      return result(
        { error: 'Data unavailable. Check the input, contract support and public RPC availability.' },
        true
      );
    }
  }
  return { name: chain.identifier, tools, call };
}

export function createChainServer(prefix, request = fetch) {
  const selected = prefix === 'all' ? [...profiles.keys()] : [prefix];
  const groups = selected.map(key => createProfile(key, request));
  const name = prefix === 'all' ? 'onfinality-evm-toolkit' : groups[0].name;
  const server = new Server({ name, version: '1.0.0' }, { capabilities: { tools: {} } });
  const tools = groups.flatMap(group => group.tools);
  const routes = new Map(groups.flatMap(group => group.tools.map(tool => [tool.name, group.call])));
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const call = routes.get(params.name);
    if (call) return call(params);
    if (groups.length === 1) return groups[0].call(params);
    return { isError: true, content: [{ type: 'text', text: '{"error":"Unknown tool"}' }] };
  });
  return server;
}
