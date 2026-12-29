import { readJson } from '../networks.js';

export function quantity(hex) {
  if (typeof hex !== 'string' || !/^0x[0-9a-f]{1,64}$/i.test(hex)) throw Error('Invalid quantity');
  return BigInt(hex);
}

export function units(value, decimals = 18) {
  const s = value.toString().padStart(decimals + 1, '0');
  if (!decimals) return s;
  const fraction = s.slice(-decimals).replace(/0+$/, '');
  return s.slice(0, -decimals) + (fraction ? '.' + fraction : '');
}

export function address(value) {
  if (typeof value !== 'string' || !/^0x[0-9a-f]{40}$/i.test(value)) throw Error('Invalid address');
  return value.toLowerCase();
}

export function word(value) {
  if (typeof value !== 'string' || !/^0x[0-9a-f]{64}$/i.test(value)) throw Error('Invalid word');
  return value;
}

export function makeRpc(chain, request) {
  const pending = new Map();
  let id = 0;
  let retryAfter = 0;
  async function send(method, params) {
    const current = ++id;
    const reply = await readJson(request, chain.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: current, method, params }),
    });
    if (reply.error?.code === -32029) throw Error('rate-limit');
    if (reply.id !== current || reply.jsonrpc !== '2.0' || reply.error || !Object.hasOwn(reply, 'result')) {
      throw Error('Invalid RPC response');
    }
    return reply.result;
  }
  return (method, params = []) => {
    if (Date.now() < retryAfter) return Promise.reject(Error('rate-limit'));
    const key = JSON.stringify([method, params]);
    if (!pending.has(key)) {
      const call = send(method, params)
        .catch((error) => {
          if (error.status === 429 || error.message === 'rate-limit') retryAfter = Date.now() + 5000;
          throw error;
        })
        .finally(() => pending.delete(key));
      pending.set(key, call);
    }
    return pending.get(key);
  };
}

export async function receipt(rpc, hash) {
  const data = await rpc('eth_getTransactionReceipt', [hash]);
  if (data === null) return null;
  if (word(data.transactionHash).toLowerCase() !== hash.toLowerCase()) throw Error('Receipt mismatch');
  return data;
}
