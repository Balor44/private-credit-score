import { describe, it, expect } from 'vitest';
import { Contract, ledger } from '../../contracts/managed/credit-score/contract/index.js';
import { createCircuitContext, createConstructorContext, sampleContractAddress } from '@midnight-ntwrk/compact-runtime';
type PS={score:number};
const coinPublicKey={bytes:new Uint8Array(32).fill(7)};
async function run(score:number,threshold:number){
 const c=new Contract<PS>({getRepaymentScore:({privateState})=>[privateState,BigInt(privateState.score)]});
 const ps={score};
 const init=await c.initialState(createConstructorContext(ps,coinPublicKey as any));
 const ctx=createCircuitContext<PS>({circuitId:'checkCreditworthiness',contractAddress:sampleContractAddress(),coinPublicKeyOrZswapState:coinPublicKey as any,contractState:init.currentContractState,privateState:ps});
 const r=await c.circuits.checkCreditworthiness(ctx,BigInt(threshold));
 return ledger(r.context.callContext.currentQueryContext.state).creditworthy;
}
describe('credit score circuit simulator',()=>{
 it('qualifies 750>=700',async()=>expect(await run(750,700)).toBe(true));
 it('fails 650>=700',async()=>expect(await run(650,700)).toBe(false));
 it('edge 700>=700',async()=>expect(await run(700,700)).toBe(true));
});
