import * as z from '@quentinadam/zod';
import { Client as BaseClient, ClientHelper, type Header } from '@quentinadam/evm-base';
import { addressFromBytes } from './addressFromBytes.ts';
import { bytesFromAddress } from './bytesFromAddress.ts';

export class Client extends BaseClient {
  readonly #helper;

  constructor(url: string, { logger, fetcher, headers }: {
    logger?: { log: (...args: unknown[]) => void };
    fetcher?: { fetch(url: string, options?: RequestInit): Promise<Response> };
    headers?: Record<string, string>;
  } = {}) {
    const helper = new ClientHelper({
      addressFromBytes,
      bytesFromAddress,
      serializeHash: (hash) => hash,
      deserializeHash: (hash) => hash,
    });
    super(url, { helper, logger, fetcher, headers });
    this.#helper = helper;
  }

  async getHeaderByNumber(blockNumber: number | 'latest' | 'safe' | 'finalized'): Promise<Header | undefined> {
    const response = await this.request({
      method: 'eth_getHeaderByNumber',
      params: [typeof blockNumber === 'number' ? this.#helper.serializeInteger(blockNumber) : blockNumber],
    });
    return this.#helper.HeaderSchema.parse(response);
  }

  async getHeaderByHash(hash: string): Promise<Header | undefined> {
    const response = await this.request({
      method: 'eth_getHeaderByHash',
      params: [this.#helper.serializeHash(hash)],
    });
    return this.#helper.HeaderSchema.parse(response);
  }

  async getFeeHistory({ blockCount, priorityFeePerGasPercentiles }: {
    blockCount: number;
    priorityFeePerGasPercentiles?: number[];
  }): Promise<
    { oldestBlock: number; baseFeesPerGas: bigint[]; gasUsedRatios: number[]; priorityFeesPerGas: bigint[][] }
  > {
    const response = await this.request({
      method: 'eth_feeHistory',
      params: [this.#helper.serializeInteger(blockCount), 'latest', priorityFeePerGasPercentiles ?? []],
    });
    return z.object({
      oldestBlock: this.#helper.HexNumberSchema,
      baseFeePerGas: z.array(this.#helper.HexBigIntSchema),
      gasUsedRatio: z.array(z.number()),
      reward: z.array(z.array(this.#helper.HexBigIntSchema)),
    }).transform(({ baseFeePerGas, gasUsedRatio, reward, ...rest }) => ({
      baseFeesPerGas: baseFeePerGas,
      gasUsedRatios: gasUsedRatio,
      priorityFeesPerGas: reward,
      ...rest,
    })).parse(response);
  }

  async sendRawTransaction(bytes: Uint8Array | string): Promise<string> {
    if (typeof bytes === 'string') {
      bytes = this.#helper.deserializeBytes(bytes);
    }
    const result = await this.request({
      method: 'eth_sendRawTransaction',
      params: [this.#helper.serializeBytes(bytes)],
    });
    return this.#helper.HashSchema.parse(result);
  }

  async getTransactionCount(address: string, blockNumber: number | 'latest' | 'pending' = 'pending'): Promise<number> {
    const result = await this.request({
      method: 'eth_getTransactionCount',
      params: [address, typeof blockNumber === 'number' ? this.#helper.serializeInteger(blockNumber) : blockNumber],
    });
    return this.#helper.HexNumberSchema.parse(result);
  }
}
