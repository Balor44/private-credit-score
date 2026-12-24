import { describe, it, expect } from 'vitest';
import { readConfig } from '../../scripts/deploy-headless.js';

const SEED = 'ab'.repeat(32);
const PASSWORD = 'correct-horse-battery-staple-42!';

describe('headless deploy config', () => {
  it('defaults to Preview with score 750 / threshold 500 in check mode', () => {
    const config = readConfig({}, ['--check']);
    expect(config.network.networkId).toBe('preview');
    expect(config.score).toBe(750);
    expect(config.threshold).toBe(500);
    expect(config.checkOnly).toBe(true);
  });

  it('accepts a hex seed and strong password for deploy mode', () => {
    const config = readConfig(
      { MIDNIGHT_SEED: SEED, PRIVATE_STATE_PASSWORD: PASSWORD },
      [],
    );
    expect(config.seed).toBe(SEED);
    expect(config.checkOnly).toBe(false);
  });

  it('rejects seed and mnemonic together without echoing either', () => {
    expect(() =>
      readConfig(
        {
          MIDNIGHT_SEED: SEED,
          MIDNIGHT_MNEMONIC: 'word '.repeat(24).trim(),
          PRIVATE_STATE_PASSWORD: PASSWORD,
        },
        [],
      ),
    ).toThrow(/only one/);
  });

  it('rejects a malformed seed without echoing it', () => {
    try {
      readConfig({ MIDNIGHT_SEED: 'not-a-seed', PRIVATE_STATE_PASSWORD: PASSWORD }, []);
      expect.unreachable();
    } catch (err) {
      expect(String(err)).toMatch(/64-character hex/);
      expect(String(err)).not.toContain('not-a-seed');
    }
  });

  it('requires a secret and password outside check mode', () => {
    expect(() => readConfig({}, [])).toThrow(/No wallet secret/);
    expect(() => readConfig({ MIDNIGHT_SEED: SEED }, [])).toThrow(
      /PRIVATE_STATE_PASSWORD/,
    );
  });

  it('validates score, threshold, contract address and endpoint overrides', () => {
    expect(() => readConfig({ CREDIT_SCORE: '70000' }, ['--check'])).toThrow(/CREDIT_SCORE/);
    expect(() => readConfig({ CONTRACT_ADDRESS: 'xyz' }, ['--check'])).toThrow(
      /CONTRACT_ADDRESS/,
    );
    expect(() => readConfig({ MIDNIGHT_INDEXER: 'not a url' }, ['--check'])).toThrow(
      /MIDNIGHT_INDEXER/,
    );
    const config = readConfig(
      { MIDNIGHT_PROOF_SERVER: 'http://127.0.0.1:6300' },
      ['--check'],
    );
    expect(config.network.proofServer).toBe('http://127.0.0.1:6300');
  });
});
