import { type MidnightProviders } from '@midnightntwrk/midnight-js-types';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnightntwrk/midnight-js-node-zk-config-provider';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import type { CreditPrivateState } from '../contracts/index.js';
import type { NetworkConfig } from './config.js';
export type CreditCircuits = 'checkCreditworthiness';
export const PRIVATE_STATE_ID = 'creditPrivateState';
export type CreditProviders = MidnightProviders<CreditCircuits, typeof PRIVATE_STATE_ID, CreditPrivateState>;
// Wallet provider is supplied by caller (Lace DApp Connector in browser, or
// wallet-sdk 2.0.1 headless). See frontend repo for browser bridge.
export function buildProviders(walletProvider:any, midnightProvider:any, accountId:string, password:string, zkConfigPath:string, config:NetworkConfig): CreditProviders {
  const zkConfigProvider = new NodeZkConfigProvider<CreditCircuits>(zkConfigPath);
  return {
    privateStateProvider: levelPrivateStateProvider<typeof PRIVATE_STATE_ID, CreditPrivateState>({
      privateStoragePasswordProvider: () => password, accountId }),
    publicDataProvider: indexerPublicDataProvider(config.indexer, config.indexerWS),
    zkConfigProvider,
    proofProvider: httpClientProofProvider(config.proofServer, zkConfigProvider),
    walletProvider, midnightProvider,
    config: { networkId: config.networkId, ttlSeconds: 3600 },
  } as CreditProviders;
}
