import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const client = new Client({ name: 'onfinality-smoke', version: '1.0.0' });
try {
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['src/index.js'] }));
  const { tools } = await client.listTools();
  assert.equal(tools.length, 6);
  for (const tool of tools) {
    const args = tool.inputSchema.required.length ? { network: 'polkadot' } : {};
    const result = await client.callTool({ name: tool.name, arguments: args });
    const data = JSON.parse(result.content[0].text);
    console.log(tool.name, data.networks?.length ?? data);
    assert(!result.isError);
    if (tool.name === 'get_latest_block') assert.match(data.height, /^[0-9]+$/);
  }
} finally {
  await client.close();
}
