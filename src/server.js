import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import manifest from './general-manifest.json' with { type: 'json' };
import { createCatalog, getHeight, pricing, reader, rpcUrl, networksUrl } from './networks.js';

function reply(data, isError = false) {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], isError };
}

export function createServer(request = fetch) {
  const catalog = createCatalog(request);
  const server = new Server(
    { name: manifest.identifier, version: manifest.version },
    { capabilities: { tools: {} } }
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: manifest.tools }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const { name, arguments: args = {} } = params;
    const spec = manifest.tools.find(tool => tool.name === name);
    if (!spec) return reply({ error: 'Unknown tool' }, true);
    const required = spec.inputSchema.required;
    if (Object.keys(args).length !== required.length ||
        required.some(key => !Object.hasOwn(args, key) || typeof args[key] !== 'string') ||
        (required.length && !/^[a-z0-9][a-z0-9-]{0,62}$/.test(args.network))) {
      return reply({ error: 'Invalid arguments', required }, true);
    }
    if (name === 'get_pricing') return reply(pricing);
    let entries;
    try {
      entries = await catalog();
    } catch {
      return reply({ error: 'Network catalog unavailable', url: networksUrl }, true);
    }
    if (name === 'list_networks') {
      const networks = entries.map(({ network, name, url }) => ({ network, name, url }));
      return reply({ networks, url: networksUrl });
    }
    const entry = entries.find(item => item.network === args.network);
    if (!entry) return reply({ error: 'Unknown public network. Use list_networks.', url: networksUrl }, true);
    const { network, url } = entry;
    if (name === 'get_network_info') return reply(entry);
    if (name === 'get_rpc_endpoint') {
      return reply({ network, endpoint: rpcUrl(network), requiresApiKey: false, url });
    }
    const adapter = reader(entry);
    if (!adapter) return reply({ network, error: 'Unsupported protocol', url }, true);
    if (name === 'get_rpc_methods') {
      return reply({ network, methods: adapter.methods, exhaustive: false, url });
    }
    if (name !== 'get_latest_block') return reply({ error: 'Unsupported tool' }, true);
    try {
      const height = await getHeight(request, rpcUrl(network), adapter);
      return reply({ network, height, unit: adapter.unit, method: adapter.methods[0], url });
    } catch (err) {
      const error = err.status === 429 ? 'Public RPC rate limit reached. Try again later.' : 'Latest height unavailable';
      return reply({ network, error, url }, true);
    }
  });
  return server;
}
