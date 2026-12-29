import { address, quantity, receipt, word } from './rpc.js';

const transfer = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
function unpack(data) {
  if (!/^0x0{24}/.test(word(data))) throw Error('Not an ABI address');
  return address('0x' + data.slice(-40));
}

export const specialist = {
  transfers: [
    'Decode up to 100 standard ERC-20 and ERC-721 Transfer events from one receipt. Amounts are raw units.',
    { hash: 'hash' },
    async (rpc, { hash }) => {
      const r = await receipt(rpc, hash);
      if (!r) return { hash, status: 'pending_or_unknown' };
      const transfers = [];
      let skipped = 0;
      for (const log of r.logs) {
        if (log.topics?.[0]?.toLowerCase() !== transfer) continue;
        try {
          const [, from, to, id] = log.topics;
          const event = { contract: address(log.address), from: unpack(from), to: unpack(to) };
          if (log.topics.length === 3) {
            transfers.push({ ...event, standard: 'ERC-20', rawAmount: quantity(word(log.data)) });
          } else if (log.topics.length === 4 && log.data === '0x') {
            transfers.push({ ...event, standard: 'ERC-721', tokenId: quantity(word(id)) });
          } else skipped++;
        } catch {
          skipped++;
        }
      }
      return { hash, transfers: transfers.slice(0, 100), total: transfers.length, skipped };
    },
  ],
  nft_owner: [
    'Read the current ERC-721 ownerOf(tokenId) for an NFT contract.',
    { contract: 'address', tokenId: 'integer' },
    async (rpc, { contract, tokenId }) => {
      const data = '0x6352211e' + BigInt(tokenId).toString(16).padStart(64, '0');
      return { contract, tokenId, owner: unpack(await rpc('eth_call', [{ to: contract, data }, 'latest'])) };
    },
  ],
};
