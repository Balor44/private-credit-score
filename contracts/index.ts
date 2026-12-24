import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import path from 'node:path';
export { Contract, ledger, pureCircuits, type Ledger, type ImpureCircuits, type PureCircuits, type Witnesses } from './managed/credit-score/contract/index.js';
import { Contract } from './managed/credit-score/contract/index.js';
export type CreditPrivateState = { score: number };
const currentDir = path.resolve(new URL(import.meta.url).pathname, '..');
export const zkConfigPath = path.resolve(currentDir, 'managed', 'credit-score');
const witnesses = {
  getRepaymentScore: ({ privateState }: { privateState: CreditPrivateState }) =>
    [privateState, BigInt(privateState.score)] as [CreditPrivateState, bigint],
};
export const CompiledCreditScoreContract = CompiledContract.make('credit-score', Contract<CreditPrivateState>).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets(zkConfigPath),
);
