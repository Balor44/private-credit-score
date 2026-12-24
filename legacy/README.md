Ledger 8 era wallet/testkit code (Midnight.js 4.1.1), kept for reference.
Does not compile against Midnight.js 6 / wallet-sdk 2. Headless deploy path
needs rewrite against wallet-sdk 2.0.1; browser path via Lace DApp Connector
is in private-credit-score-frontend.

This directory is excluded from tsconfig.json, so CI typecheck/simulator
only cover the Ledger 9 code in src/ and contracts/. The old
src/test/hw.test.ts duplicate was removed; hw.ledger8.test.ts here is the
preserved copy.
