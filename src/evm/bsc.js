import { quantity, word } from './rpc.js';

function encode(account) {
  return account.slice(2).toLowerCase().padStart(64, '0');
}

async function read(rpc, token, data) {
  const raw = await rpc('eth_call', [{ to: token, data }, 'latest']);
  return quantity(word(raw));
}

export const specialist = {
  bep20_balance: [
    'Read a BEP-20 balanceOf(owner) in raw token units without assuming decimals.',
    { token: 'address', owner: 'address' },
    async (rpc, { token, owner }) => ({
      token,
      owner,
      rawBalance: await read(rpc, token, '0x70a08231' + encode(owner)),
    }),
  ],
  bep20_allowance: [
    'Read a BEP-20 allowance(owner, spender) in raw units and flag the maximum uint256 value.',
    { token: 'address', owner: 'address', spender: 'address' },
    async (rpc, { token, owner, spender }) => {
      const rawAllowance = await read(rpc, token, '0xdd62ed3e' + encode(owner) + encode(spender));
      return { token, owner, spender, rawAllowance, isMaxUint256: rawAllowance === 2n ** 256n - 1n };
    },
  ],
};
