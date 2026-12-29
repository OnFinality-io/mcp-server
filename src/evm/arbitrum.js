import { quantity, receipt, units } from './rpc.js';

export const specialist = {
  fee_breakdown: [
    'Split the actual gas fee into parent-chain data and L2 execution when gasUsedForL1 is present.',
    { hash: 'hash' },
    async (rpc, { hash }) => {
      const r = await receipt(rpc, hash);
      if (!r) return { hash, status: 'pending_or_unknown' };
      const price = quantity(r.effectiveGasPrice);
      const gas = quantity(r.gasUsed);
      const totalWei = gas * price;
      const total = { hash, totalWei, totalEth: units(totalWei) };
      if (r.gasUsedForL1 == null) return { ...total, splitAvailable: false };
      // Nitro expresses the L1 data charge in L2 gas units, already included in gasUsed.
      const parent = quantity(r.gasUsedForL1);
      if (parent > gas) throw Error('Inconsistent receipt');
      return {
        ...total,
        splitAvailable: true,
        l1DataWei: parent * price,
        l2ExecutionWei: (gas - parent) * price,
      };
    },
  ],
  block_context: [
    'Read an Arbitrum One block by decimal L2 height and show its reported L1 block context.',
    { height: 'integer' },
    async (rpc, { height }) => {
      const b = await rpc('eth_getBlockByNumber', ['0x' + BigInt(height).toString(16), false]);
      if (!b) return { height, status: 'unknown_block' };
      if (quantity(b.number) !== BigInt(height)) throw Error('Wrong block');
      return {
        height,
        timestampSeconds: quantity(b.timestamp),
        l1BlockNumber: b.l1BlockNumber == null ? null : quantity(b.l1BlockNumber),
      };
    },
  ],
};
