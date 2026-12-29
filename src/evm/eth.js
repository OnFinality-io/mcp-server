import { quantity, units } from './rpc.js';

export const specialist = {
  fee_history: [
    'Show five recent blocks of EIP-1559 base fees, 50th percentile tips and next base fee, in wei.',
    {},
    async (rpc) => {
      const data = await rpc('eth_feeHistory', ['0x5', 'latest', [50]]);
      const oldest = quantity(data.oldestBlock);
      if (data.baseFeePerGas.length !== 6 || data.reward.length !== 5) throw Error('Incomplete history');
      const blocks = data.reward.map((row, i) => ({
        height: oldest + BigInt(i),
        baseFeeWei: quantity(data.baseFeePerGas[i]),
        medianTipWei: quantity(row[0]),
      }));
      return { blocks, nextBaseFeeWei: quantity(data.baseFeePerGas[5]) };
    },
  ],
  fee_budget: [
    'Calculate the maximum ETH execution fee from a gas limit and a fee cap in wei per gas. Offline, excludes blob fees.',
    { gasLimit: 'integer', maxFeePerGasWei: 'integer' },
    async (_, args) => {
      const maximumWei = BigInt(args.gasLimit) * BigInt(args.maxFeePerGasWei);
      return { ...args, maximumWei, maximumEth: units(maximumWei) };
    },
  ],
};
