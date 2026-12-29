import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const profiles = { eth: 1, polygon: 137, bsc: 56, arbitrum: 42161 };
const selected = process.argv.slice(2).filter((x) => x !== '--live');
for (const prefix of selected.length ? selected : Object.keys(profiles)) {
  assert(Object.hasOwn(profiles, prefix), 'Unknown chain');
  const client = new Client({ name: 'smoke', version: '1.0.0' });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ['src/index.js', '--chain', prefix],
      })
    );
    const { tools } = await client.listTools();
    assert.equal(tools.length, 7);
    const call = async (suffix) => {
      const response = await client.callTool({ name: prefix + '_' + suffix, arguments: {} });
      const data = JSON.parse(response.content[0].text);
      assert(!response.isError, data.error);
      return data;
    };
    const info = await call('network');
    assert.equal(info.chainId, profiles[prefix]);
    console.log(info.name, tools.length, 'tools via stdio', info.url);
    if (process.argv.includes('--live')) {
      const data = await call('latest_block');
      assert.match(data.height, /^[0-9]+$/);
      console.log('Live height:', data.height);
    }
  } catch (err) {
    console.error(prefix, err.message);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}
