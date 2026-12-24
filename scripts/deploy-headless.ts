/**
 * Headless deploy + threshold check for the private credit score contract.
 *
 * No browser wallet involved: the Wallet SDK (via testkit-js
 * MidnightWalletProvider) balances and submits, proving goes to the local
 * proof server. This is the path that keeps working when Lace will not sync.
 *
 * The seed/mnemonic is read ONLY from the environment on the machine running
 * this script. It is never logged, never written to disk by this script, and
 * must never be committed. See HEADLESS-DEPLOY.txt for the runbook.
 *
 * Usage:
 *   npm run deploy:check    # dry run: validate config, sync, report balances
 *   npm run deploy:preview  # deploy (or join CONTRACT_ADDRESS) + check threshold
 */
import pino from 'pino';
import { deployContract, findDeployedContract } from '@midnightntwrk/midnight-js-contracts';
import { ContractState } from '@midnightntwrk/midnight-js-protocol/v9/compact-runtime';
import {
  DAppConnectorWalletAdapter,
  FluentWalletBuilder,
  MidnightWalletProvider,
  syncWallet,
  type EnvironmentConfiguration,
} from '@midnightntwrk/testkit-js';
import { CompiledCreditScoreContract, ledger, zkConfigPath } from '../contracts/index.js';
import { getConfig, type NetworkConfig } from '../src/config.js';
import { buildProviders, PRIVATE_STATE_ID } from '../src/providers.js';

export interface HeadlessConfig {
  network: NetworkConfig;
  seed?: string;
  mnemonic?: string;
  password: string;
  score: number;
  threshold: number;
  contractAddress?: string;
  checkOnly: boolean;
}

function parseUint16(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 65535) {
    throw new Error(`${name} must be a whole number between 0 and 65535.`);
  }
  return n;
}

function requireUrl(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid URL: ${value}`);
  }
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) {
    throw new Error(`${name} must be http(s) or ws(s): ${value}`);
  }
  return value;
}

/**
 * Validate environment into a config. Pure and unit-tested; error messages
 * never echo secret values.
 */
export function readConfig(
  env: Record<string, string | undefined>,
  argv: string[],
): HeadlessConfig {
  const checkOnly = argv.includes('--check');
  const base = getConfigFromEnv(env);
  const network: NetworkConfig = {
    ...base,
    indexer: requireUrl('MIDNIGHT_INDEXER', env['MIDNIGHT_INDEXER'] ?? base.indexer),
    indexerWS: requireUrl('MIDNIGHT_INDEXER_WS', env['MIDNIGHT_INDEXER_WS'] ?? base.indexerWS),
    node: requireUrl('MIDNIGHT_NODE', env['MIDNIGHT_NODE'] ?? base.node),
    nodeWS: requireUrl('MIDNIGHT_NODE_WS', env['MIDNIGHT_NODE_WS'] ?? base.nodeWS),
    proofServer: requireUrl(
      'MIDNIGHT_PROOF_SERVER',
      env['MIDNIGHT_PROOF_SERVER'] ?? base.proofServer,
    ),
  };

  const seed = env['MIDNIGHT_SEED']?.trim() || undefined;
  const mnemonic = env['MIDNIGHT_MNEMONIC']?.trim() || undefined;
  if (seed && mnemonic) {
    throw new Error('Set only one of MIDNIGHT_SEED and MIDNIGHT_MNEMONIC, not both.');
  }
  if (seed && !/^[0-9a-fA-F]{64}$/.test(seed)) {
    throw new Error('MIDNIGHT_SEED must be a 64-character hex seed (32 bytes).');
  }
  if (mnemonic && mnemonic.split(/\s+/).length < 12) {
    throw new Error('MIDNIGHT_MNEMONIC must be a 12 or 24 word mnemonic.');
  }
  if (!checkOnly && !seed && !mnemonic) {
    throw new Error(
      'No wallet secret in the environment. Set MIDNIGHT_SEED (64-char hex) or ' +
        'MIDNIGHT_MNEMONIC on this machine only. See HEADLESS-DEPLOY.txt.',
    );
  }

  const password = env['PRIVATE_STATE_PASSWORD'] ?? '';
  if (!checkOnly && password.length < 16) {
    throw new Error(
      'PRIVATE_STATE_PASSWORD must be at least 16 characters (it encrypts the ' +
        'private score store on this machine).',
    );
  }

  const contractAddress = env['CONTRACT_ADDRESS']?.trim().toLowerCase() || undefined;
  if (contractAddress && !/^[0-9a-f]{64}$/.test(contractAddress)) {
    throw new Error('CONTRACT_ADDRESS must be 64 hex characters.');
  }

  return {
    network,
    seed,
    mnemonic,
    password,
    score: parseUint16('CREDIT_SCORE', env['CREDIT_SCORE'], 750),
    threshold: parseUint16('CREDIT_THRESHOLD', env['CREDIT_THRESHOLD'], 500),
    contractAddress,
    checkOnly,
  };
}

function getConfigFromEnv(env: Record<string, string | undefined>): NetworkConfig {
  const previous = process.env['MIDNIGHT_NETWORK'];
  process.env['MIDNIGHT_NETWORK'] = env['MIDNIGHT_NETWORK'] ?? 'preview';
  try {
    return getConfig();
  } finally {
    if (previous === undefined) delete process.env['MIDNIGHT_NETWORK'];
    else process.env['MIDNIGHT_NETWORK'] = previous;
  }
}

async function probe(name: string, url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    console.log(`  ${name}: reachable (HTTP ${res.status}) ${url}`);
    return true;
  } catch {
    console.log(`  ${name}: NOT reachable ${url}`);
    return false;
  }
}

async function main(): Promise<void> {
  const config = readConfig(process.env, process.argv.slice(2));
  const { network } = config;
  console.log(`Network: ${network.networkId}`);
  console.log(`Indexer: ${network.indexer}`);
  console.log(`Node: ${network.node}`);
  console.log(`Proof server: ${network.proofServer}`);

  if (config.checkOnly) {
    console.log('Dry run (--check): nothing will be sent.');
    await probe('indexer', network.indexer);
    await probe('proof server', network.proofServer);
    if (!config.seed && !config.mnemonic) {
      console.log(
        'No MIDNIGHT_SEED / MIDNIGHT_MNEMONIC set, so balance and DUST were not checked. ' +
          'Config itself is valid.',
      );
      return;
    }
  }

  const logger = pino({ level: process.env['LOG_LEVEL'] ?? 'warn' });
  const envConfig: EnvironmentConfiguration = {
    walletNetworkId: network.networkId as EnvironmentConfiguration['walletNetworkId'],
    ...network,
  };

  const builder = FluentWalletBuilder.forEnvironment(envConfig);
  const { wallet, seeds, keystore } = await (
    config.mnemonic ? builder.withMnemonic(config.mnemonic) : builder.withSeed(config.seed!)
  ).buildWithoutStarting();
  const walletProvider = await MidnightWalletProvider.withWallet(
    logger,
    envConfig,
    wallet,
    seeds,
    keystore,
  );

  try {
    await walletProvider.start(false);
    console.log('Syncing wallet (this can take a minute on Preview)…');
    await syncWallet(wallet, 2_000, 300_000);

    const adapter = new DAppConnectorWalletAdapter(
      {
        wallet,
        unshieldedKeystore: keystore,
        dustSecretKey: walletProvider.dustSecretKey,
      },
      envConfig,
    );
    const { unshieldedAddress } = await adapter.getUnshieldedAddress();
    const unshieldedBalances = await adapter.getUnshieldedBalances();
    const dust = await adapter.getDustBalance();
    console.log(`Wallet unshielded address: ${unshieldedAddress}`);
    for (const [token, amount] of Object.entries(unshieldedBalances)) {
      console.log(`  unshielded ${token}: ${amount}`);
    }
    console.log(`  DUST balance: ${dust.balance} (cap ${dust.cap})`);
    if (dust.balance === 0n) {
      console.log(
        'WARNING: DUST balance is 0. Register tNIGHT for DUST generation in 1AM/Lace ' +
          'and wait for it to accumulate before deploying.',
      );
      if (!config.checkOnly) throw new Error('DUST balance is 0; cannot pay fees.');
    }

    if (config.checkOnly) {
      console.log('Dry run complete. Config, sync and balances checked; nothing sent.');
      return;
    }

    const providers = buildProviders(
      walletProvider,
      walletProvider,
      unshieldedAddress,
      config.password,
      zkConfigPath,
      network,
    );

    let contractAddress = config.contractAddress;
    let contract;
    if (contractAddress) {
      console.log(`Joining existing contract ${contractAddress}…`);
      const stored = await providers.privateStateProvider
        .forContract(contractAddress)
        .get(PRIVATE_STATE_ID);
      contract = await findDeployedContract(providers, {
        contractAddress,
        compiledContract: CompiledCreditScoreContract,
        privateStateId: PRIVATE_STATE_ID,
        ...(stored === null ? { initialPrivateState: { score: config.score } } : {}),
      });
    } else {
      console.log('Deploying private credit score contract…');
      const deployed = await deployContract(providers, {
        compiledContract: CompiledCreditScoreContract,
        privateStateId: PRIVATE_STATE_ID,
        initialPrivateState: { score: config.score },
      });
      contract = deployed;
      contractAddress = deployed.deployTxData.public.contractAddress;
      console.log(`Deployed. Contract address: ${contractAddress}`);
      console.log('Save that address; set CONTRACT_ADDRESS to rejoin without redeploying.');
    }

    console.log(
      `Checking threshold ${config.threshold} (score stays private, only the boolean is published)…`,
    );
    const tx = await contract.callTx.checkCreditworthiness(BigInt(config.threshold));
    console.log(`checkCreditworthiness tx ${tx.public.txId} · block ${tx.public.blockHeight}`);

    const read = await providers.publicDataProvider.queryContractState(contractAddress);
    if (read === null) throw new Error('No contract state found at that address (yet).');
    const state = ledger(read.contractState.deserialize({ v9: ContractState }).data);
    console.log(`Public result: creditworthy = ${state.creditworthy}`);
  } finally {
    await walletProvider.stop().catch(() => undefined);
  }
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  main().catch((err: unknown) => {
    console.error(`Failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
