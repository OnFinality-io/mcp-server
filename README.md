<img src="./icon.png" width="72" alt="OnFinality">

# OnFinality EVM Toolkit and Blockchain RPC MCP Server

Check a wallet balance, inspect a transaction or compare network fees from your MCP client. All tools are read-only. You do not need an API key, wallet connection or signing credentials.

Use `--chain all` to start **OnFinality EVM Toolkit** with all 28 tools in one process. Choose a mainnet below for seven local tools per chain, or use the [general server](#general-server) for six network discovery and pricing tools. The four chain servers use stdio and call OnFinality's public RPC endpoints directly. The hosted HTTP endpoint exposes the general server only.

| Mainnet and RPC guide | Chain ID | Startup option | Example task |
| --- | ---: | --- | --- |
| [Ethereum](https://onfinality.io/en/networks/eth) | 1 | `--chain eth` | Calculate the maximum ETH cost of a transfer |
| [Polygon PoS](https://onfinality.io/en/networks/polygon) | 137 | `--chain polygon` | Compare an NFT transfer recipient with its current owner |
| [BNB Smart Chain](https://onfinality.io/en/networks/bnb) | 56 | `--chain bsc` | Check how much of a BEP-20 token a spender can use |
| [Arbitrum One](https://onfinality.io/en/networks/arbitrum) | 42161 | `--chain arbitrum` | Separate L1 data costs from L2 execution costs |

## Install locally

Use Git and Node.js 22.12 or later. Run these commands in a terminal.

```sh
git clone https://github.com/OnFinality-io/mcp-server.git
cd mcp-server
npm ci --ignore-scripts
npm run smoke:chains
```

### OnFinality EVM Toolkit for LobeHub Desktop

Use this local stdio configuration for all four chains. Replace the example path with the absolute path to your clone. No API key or environment variables are required.

```json
{
  "mcpServers": {
    "onfinality-evm-toolkit": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server/src/index.js", "--chain", "all"]
    }
  }
}
```

Try “Use eth_fee_budget to calculate the maximum execution fee for 21,000 gas at 30 gwei.” This runs offline and should return 0.00063 ETH.

### Individual chain servers

For a smaller tool list, configure individual chains instead of the combined toolkit. Add the servers you want to your client's MCP configuration. Replace each example path with the absolute path to your clone. If your client cannot find Node, give the full path to the Node executable.

```json
{
  "mcpServers": {
    "onfinality-eth": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server/src/index.js", "--chain", "eth"]
    },
    "onfinality-polygon": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server/src/index.js", "--chain", "polygon"]
    },
    "onfinality-bsc": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server/src/index.js", "--chain", "bsc"]
    },
    "onfinality-arbitrum": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server/src/index.js", "--chain", "arbitrum"]
    }
  }
}
```

Your client launches each process and sends JSON-RPC messages on stdin. The server reserves stdout for MCP. To check your configuration, ask for the network name and chain ID before making a live query.

## Five tools on every chain

Replace `<chain>` with `eth`, `polygon`, `bsc` or `arbitrum`. For example, `polygon_balance` returns POL and `bsc_balance` returns BNB. Tool results include the chain ID and a link to the matching network guide.

| Tool | Required inputs | Result |
| --- | --- | --- |
| `<chain>_network` | None | Mainnet ID, native currency, public RPC URL and explorer, available offline |
| `<chain>_balance` | `address` | Native balance at the latest block in base units and whole coins |
| `<chain>_gas_price` | None | Suggested price per gas in wei and gwei |
| `<chain>_latest_block` | None | Latest block height |
| `<chain>_receipt` | `hash` | Status, block height, gas used and a transaction explorer link |

All inputs are strings. Addresses use 20 bytes of hexadecimal and transaction hashes use 32 bytes, both prefixed with `0x`. Pass integers as unsigned decimal strings. Amounts and heights are returned as decimal strings to preserve precision. A missing receipt can mean the transaction is pending, unknown or on another chain.

## Ethereum — EIP-1559 fees

> Show the last five Ethereum blocks and their median priority fees. What is the execution fee cap for 21,000 gas at 30 gwei?

- `eth_fee_history` takes no arguments. It requests five blocks of base fees, gas-weighted 50th percentile priority fees and the next block's base fee. The historical tips are samples, not forecasts.
- `eth_fee_budget` runs offline. Pass `{"gasLimit":"21000","maxFeePerGasWei":"30000000000"}` to get a maximum execution cost of **0.00063 ETH**. Actual fees may be lower. Blob fees are separate.

[Ethereum RPC setup](https://onfinality.io/en/networks/eth) · [Ethereum gas reference](https://ethereum.org/en/developers/docs/gas/)

## Polygon PoS — token transfers and NFT ownership

> Find the NFTs transferred in this Polygon transaction. Does the recipient still own them?

- `polygon_transfers` accepts a transaction `hash` and decodes standard ERC-20 and ERC-721 Transfer events from its receipt. It returns up to 100 matches, the total count and the number of malformed or unsupported Transfer events skipped. Token amounts use raw units.
- `polygon_nft_owner` reads the latest ERC-721 owner using `contract` and `tokenId`. A past recipient can differ from the current owner.

Check the emitting contract before relying on an event. This decoder does not trace native POL movements or ERC-1155 transfers.

[Polygon RPC setup](https://onfinality.io/en/networks/polygon) · [ERC-721 reference](https://eips.ethereum.org/EIPS/eip-721)

## BNB Smart Chain — BEP-20 balances and allowances

> Compare this wallet's token balance with its allowance for a specific spender. Is the allowance set to the maximum uint256 value?

- `bsc_bep20_balance` accepts the `token` contract and `owner` address. It reads the token's balanceOf value.
- `bsc_bep20_allowance` also requires the `spender` address. It returns the raw allowance and `isMaxUint256`. It never requests or changes approvals.

Compare values for the same token. Neither tool assumes 18 decimals. These are separate reads of the latest state and may land in different blocks.

[BSC RPC setup](https://onfinality.io/en/networks/bnb) · [Token interface reference](https://eips.ethereum.org/EIPS/eip-20)

## Arbitrum One — L1 data and L2 execution

> Break down this Arbitrum transaction fee and check which Ethereum block the L2 block references.

- `arbitrum_fee_breakdown` accepts a transaction `hash`. The total gas fee already includes the L1 data charge. The tool multiplies `gasUsedForL1` by the effective gas price and subtracts that amount from the total to get the L2 component. If the receipt omits this field, it returns the total with `splitAvailable: false`.
- `arbitrum_block_context` accepts an L2 `height` in decimal format and returns the block timestamp and reported `l1BlockNumber`, or null if unavailable. This context does not establish finality.

[Arbitrum RPC setup](https://onfinality.io/en/networks/arbitrum) · [Arbitrum fee accounting](https://docs.arbitrum.io/how-arbitrum-works/deep-dives/gas-and-fees)

## General server

Omit `--chain` and its value for local network discovery. Alternatively, connect to the hosted server with Streamable HTTP and leave authorization headers empty.

```json
{
  "mcpServers": {
    "onfinality": {
      "type": "http",
      "url": "https://api.onfinality.io/api/v1/public/mcp"
    }
  }
}
```

The general server uses catalog keys. For BNB Smart Chain, pass `{"network":"bnb"}` to the general tools even though the local chain flag is `bsc`.

| Tool | Arguments | Result |
| --- | --- | --- |
| `list_networks` | `{}` | Available network keys, names and guide URLs |
| `get_network_info` | `{"network":"eth"}` | Display name, protocol and environment |
| `get_rpc_endpoint` | `{"network":"eth"}` | Public HTTPS endpoint and key requirement |
| `get_rpc_methods` | `{"network":"solana"}` | Selected read methods for the protocol, with availability varying by network |
| `get_latest_block` | `{"network":"polkadot"}` | Decimal string height, method and unit. Some chains use checkpoints or ledgers |
| `get_pricing` | `{}` | Snapshot of standard monthly USD plans and request unit limits |

## Testing and privacy

- `npm test` runs offline tests. `npm run smoke:chains` checks all four local servers over stdio without making RPC calls.
- `npm run smoke:chains -- --live` checks live heights. Append a chain flag value such as `eth` to test one network. `npm run smoke` checks the original six tools with live data.
- The general server caches the [network catalog](https://api.onfinality.io/api/v1/public/network-specs) for five minutes. Check [current pricing](https://onfinality.io/en/pricing) for changes to the bundled snapshot.
- Public queries disclose the requested addresses, transaction hashes or block numbers and your IP address to the provider. Never supply credentials or seed phrases. Tools accept no arbitrary RPC methods, raw calldata or custom hosts. Public rate limits can interrupt live queries. Wait before retrying.

[MIT license](LICENSE) · [Report a security issue](SECURITY.md)
