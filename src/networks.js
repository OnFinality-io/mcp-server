export const networksUrl = 'https://onfinality.io/en/networks';
const catalogUrl = 'https://api.onfinality.io/api/v1/public/network-specs';

// Published RPC tiers for this release. No account-specific pricing.
export const pricing = {
  currency: 'USD',
  url: 'https://onfinality.io/en/pricing',
  plans: [
    { name: 'Developer', monthlyPrice: 0, dailyRU: 400000, ruPerSecond: 40 },
    { name: 'Growth', monthlyPrice: 49, monthlyRU: 20000000, ruPerSecond: 200 },
    { name: 'Accelerate', monthlyPrice: 249, monthlyRU: 100000000, ruPerSecond: 500 },
  ],
};

export async function readJson(request, url, options = {}) {
  const response = await request(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!response.ok) {
    await response.body?.cancel();
    throw Object.assign(new Error('Upstream unavailable'), { status: response.status });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error('Unexpected response size');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function createCatalog(request) {
  let pending;
  let expires = 0;
  return async () => {
    if (!pending || Date.now() >= expires) {
      expires = Date.now() + 300000;
      pending = readJson(request, catalogUrl).then(rows => {
        const entries = rows.filter(row =>
          row?.isPublic === true && Array.isArray(row.services) && row.services.includes('api') &&
          typeof row.key === 'string' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(row.key)
        ).map(row => ({
          network: row.key,
          name: row.displayName || row.key,
          protocol: row.protocolKey,
          environment: typeof row.isMainNet !== 'boolean' ? 'unknown' : row.isMainNet ? 'mainnet' : 'testnet',
          url: networksUrl + '/' + row.key,
        }));
        if (!entries.length) throw new Error('Empty catalog');
        return entries;
      }).catch(error => {
        pending = undefined;
        throw error;
      });
    }
    return pending;
  };
}

export function rpcUrl(network) {
  const paths = new Map([
    ['avalanche', '/public/ext/bc/C/rpc'],
    ['aptos', '/v1/public'],
    ['hyperliquid', '/evm/public'],
  ]);
  return 'https://' + network + '.api.onfinality.io' + (paths.get(network) ?? '/public');
}

// Only the first method of each profile is invoked. Callers cannot supply RPC payloads.
const evm = { methods: ['eth_blockNumber', 'eth_chainId', 'eth_getBalance', 'eth_getBlockByNumber'], unit: 'block' };
const substrate = {
  methods: ['chain_getHeader', 'chain_getBlock', 'chain_getBlockHash', 'system_chain', 'system_health'],
  unit: 'block', extract: r => r?.number,
};

export function reader({ network, protocol }) {
  switch (network) {
    case 'aptos': return { methods: ['GET /'], rest: '', unit: 'block', extract: r => r?.block_height };
    case 'stellar': return { methods: ['getLatestLedger', 'getHealth'], unit: 'ledger', extract: r => r?.sequence };
    case 'starknet': return { methods: ['starknet_blockNumber', 'starknet_chainId'], unit: 'block' };
    case 'dymension':
    case 'kava':
    case 'evmos': return evm;
  }
  switch (protocol) {
    case 'ethereum':
    case 'avalanche': return evm;
    case 'polkadot':
    case 'polkadot-parachain':
    case 'substrate': return substrate;
    case 'solana': return { methods: ['getBlockHeight', 'getHealth', 'getBalance', 'getAccountInfo', 'getTransaction'], unit: 'block' };
    case 'cosmos': return { methods: ['GET /block'], rest: '/block', unit: 'block', extract: r => r?.result?.block?.header?.height };
    case 'bitcoin': return { methods: ['getblockcount', 'getbestblockhash'], unit: 'block', version: '1.0' };
    case 'ton': return { methods: ['getMasterchainInfo'], unit: 'masterchain sequence', extract: r => r?.last?.seqno };
    case 'sui': return { methods: ['sui_getLatestCheckpointSequenceNumber', 'sui_getTotalTransactionBlocks'], unit: 'checkpoint' };
  }
}

export async function getHeight(request, url, adapter) {
  const data = adapter.rest !== undefined
    ? await readJson(request, url + adapter.rest)
    : await readJson(request, url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: adapter.version ?? '2.0', id: 1, method: adapter.methods[0], params: [] }),
      });
  if (data?.error) throw new Error('RPC error');
  const result = adapter.rest !== undefined ? data : data?.result;
  const value = adapter.extract ? adapter.extract(result) : result;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value === 'string' && /^(0x[0-9a-f]{1,32}|[0-9]{1,40})$/i.test(value)) return BigInt(value).toString();
  throw new Error('Invalid block height');
}
