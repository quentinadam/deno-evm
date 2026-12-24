import { assert, assertEquals } from '@quentinadam/assert';
import { ensure } from '@quentinadam/ensure';
import * as z from '@quentinadam/zod';
import { Client, ClientError } from './mod.ts';

Deno.test('Client sends requests through the given fetcher, with the given headers', async () => {
  const requests: { url: string; headers: Headers }[] = [];
  const fetcher = {
    fetch: async (url: string, options?: RequestInit) => {
      requests.push({ url, headers: new Headers(options?.headers) });
      return await Promise.resolve(Response.json({ jsonrpc: '2.0', id: 0, result: '0x89' }));
    },
  };
  const client = new Client('https://rpc.example', { fetcher, headers: { Authorization: 'Bearer token' } });
  assert(await client.getChainId() === 137);
  const [request] = requests;
  assert(requests.length === 1 && request !== undefined && request.url === 'https://rpc.example');
  assert(request.headers.get('Authorization') === 'Bearer token');
});

Deno.test('Client gets the code at a checksummed address', async () => {
  const bodies: unknown[] = [];
  const fetcher = {
    fetch: async (_url: string, options?: RequestInit) => {
      bodies.push(JSON.parse(String(options?.body)));
      return await Promise.resolve(Response.json({ jsonrpc: '2.0', id: 0, result: '0x6080' }));
    },
  };
  const client = new Client('https://rpc.example', { fetcher });
  const code = await client.getCode({ address: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed' });
  assert(code.toHex() === '6080');
  const [body] = bodies;
  assert(
    JSON.stringify(body) === JSON.stringify({
      method: 'eth_getCode',
      params: ['0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed', 'latest'],
      id: 0,
      jsonrpc: '2.0',
    }),
  );
});

Deno.test('Client gets the transaction count at the pending block, or at the given block number', async () => {
  const bodies: unknown[] = [];
  const fetcher = {
    fetch: async (_url: string, options?: RequestInit) => {
      bodies.push(JSON.parse(String(options?.body)));
      return await Promise.resolve(Response.json({ jsonrpc: '2.0', id: 0, result: '0x1a' }));
    },
  };
  const client = new Client('https://rpc.example', { fetcher });
  const address = '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed';
  assert(await client.getTransactionCount(address) === 26);
  assert(await client.getTransactionCount(address, 'latest') === 26);
  assert(await client.getTransactionCount(address, 1000) === 26);
  assert(
    JSON.stringify(bodies.map((body) => z.object({ params: z.unknown() }).parse(body).params)) ===
      JSON.stringify([[address, 'pending'], [address, 'latest'], [address, '0x3e8']]),
  );
});

Deno.test('Client rejects with a ClientError carrying the JSON-RPC error', async () => {
  const fetcher = {
    fetch: async () => {
      return await Promise.resolve(
        Response.json({ jsonrpc: '2.0', id: 0, error: { code: 3, message: 'execution reverted', data: '0x' } }),
      );
    },
  };
  const client = new Client('https://rpc.example', { fetcher });
  const error = await client.getChainId().then(() => undefined, (error: unknown) => error);
  assert(error instanceof ClientError && error.code === 3 && error.data === '0x');
});

function headerFetcher(method: string, responses: { parameter: string; result: unknown }[]) {
  let id = 0;
  return {
    fetch: async (_url: string, options?: RequestInit) => {
      const { parameter, result } = ensure(responses[id]);
      assertEquals(JSON.parse(String(options?.body)), { method, params: [parameter], id, jsonrpc: '2.0' });
      return await Promise.resolve(Response.json({ jsonrpc: '2.0', id: id++, result }));
    },
  };
}

Deno.test('Client gets a header by block number or tag', async () => {
  const header = { hash: '0x01', parentHash: '0x02', number: '0x10', timestamp: '0x3e8' };
  const fetcher = headerFetcher('eth_getHeaderByNumber', [
    { parameter: '0x10', result: { ...header, baseFeePerGas: '0x3b9aca00', transactions: ['0x03'] } },
    { parameter: 'latest', result: header },
    { parameter: 'safe', result: { ...header, number: '0xf' } },
    { parameter: 'finalized', result: { ...header, number: '0xe' } },
    { parameter: '0x11', result: null },
  ]);
  const client = new Client('https://rpc.example', { fetcher });
  const result = ensure(await client.getHeaderByNumber(16));
  assert(result.number === 16 && result.timestamp.getTime() === 1_000_000);
  assert(result.baseFeePerGas === 1_000_000_000n && !('transactions' in result));
  assert(ensure(await client.getHeaderByNumber('latest')).baseFeePerGas === undefined);
  assert((await client.getHeaderByNumber('safe'))?.number === 15);
  assert((await client.getHeaderByNumber('finalized'))?.number === 14);
  assert(await client.getHeaderByNumber(17) === undefined);
});

Deno.test('Client gets a header by block hash', async () => {
  const fetcher = headerFetcher('eth_getHeaderByHash', [
    { parameter: '0x01', result: { hash: '0x01', parentHash: '0x02', number: '0x10', timestamp: '0x3e8' } },
    { parameter: '0x03', result: null },
  ]);
  const client = new Client('https://rpc.example', { fetcher });
  const header = ensure(await client.getHeaderByHash('0x01'));
  assert(header.hash === '0x01' && header.parentHash === '0x02');
  assert(await client.getHeaderByHash('0x03') === undefined);
});
