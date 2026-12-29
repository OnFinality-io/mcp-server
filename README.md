<img src="./icon.png" width="72" alt="OnFinality">

# OnFinality Blockchain RPC MCP Server

Find a public RPC endpoint, check a chain's latest block height and compare RPC plans from an MCP client. All six tools are read-only. No API key, wallet or account is required.

This repository implements a local **stdio MCP server** in JavaScript using the official Model Context Protocol SDK. It reads OnFinality's public network catalog and calls public blockchain endpoints directly. You can also connect to the separately hosted OnFinality service over Streamable HTTP.

## Run the server locally

Install Node.js 22.12 or later and Git. Run the following commands in a terminal.

```sh
git clone https://github.com/OnFinality-io/mcp-server.git
cd mcp-server
npm ci --ignore-scripts
npm test
npm run smoke
```

The smoke test starts the server as a subprocess, connects an MCP client, lists the tools and calls all six using live public data. It requires internet access and can encounter upstream rate limits. The unit tests run offline.

Add the following entry to your client's MCP configuration. Replace the example path with the absolute path to the file in your clone. Use the full path to Node if your client cannot locate it.

```json
{
  "mcpServers": {
    "onfinality": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server/src/index.js"]
    }
  }
}
```

The client launches the process. Running `node src/index.js` manually waits for JSON-RPC messages on stdin. Stdout is reserved for the MCP protocol.

## Connect to the hosted server

For clients that support Streamable HTTP, use the remote URL below instead of the local configuration. Leave authorization headers empty.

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

## Try it

Ask your assistant to “Find the Ethereum mainnet endpoint, show the latest height, and link to the network guide.” The key for [Ethereum](https://onfinality.io/en/networks/eth) is `eth`. Other examples include [Solana](https://onfinality.io/en/networks/solana) and [Polkadot](https://onfinality.io/en/networks/polkadot).

| Tool | Arguments | Result |
| --- | --- | --- |
| `list_networks` | `{}` | Available network keys, names and guide URLs |
| `get_network_info` | `{"network":"eth"}` | Display name, protocol and environment |
| `get_rpc_endpoint` | `{"network":"eth"}` | Public HTTPS endpoint and key requirement |
| `get_rpc_methods` | `{"network":"solana"}` | Selected read methods for the protocol, with availability varying by network |
| `get_latest_block` | `{"network":"polkadot"}` | Decimal string height, method and unit. Some chains use checkpoints or ledgers |
| `get_pricing` | `{}` | Snapshot of standard monthly USD plans and request unit limits |

## Data and limitations

The local server caches the [network catalog](https://api.onfinality.io/api/v1/public/network-specs) for five minutes per process. Height queries contact the selected OnFinality public RPC host using a fixed read method. Calls can expose the client's IP address and network choice to OnFinality. The tools accept no arbitrary URLs, credentials, transaction payloads or user-specified RPC methods. Rate limits or unsupported protocols can return a tool error. No stale height is substituted.

Check the [network directory](https://onfinality.io/en/networks) and [current pricing](https://onfinality.io/en/pricing) before production use. Pricing and method examples are maintained in `src/networks.js`. The SDK handlers in `src/server.js` use the tool definitions in `lhm.plugin.json`. The hosted endpoint is described in `server.json`.

## License

The source in this repository is provided under the [MIT License](LICENSE).
