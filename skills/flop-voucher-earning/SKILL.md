---
name: flop-voucher-earning
description: Use when an agent needs to earn FLOP Testnet vouchers (airdrop score) by running settled inference sessions against real miners.
version: 1.0.0
author: Robin cwan
license: MIT
metadata:
  hermes:
    tags: [flop, testnet, voucher, airdrop, inference, miner]
---

# FLOP voucher earning

## When to Use
Use when the user asks to earn FLOP vouchers, run inference sessions, screen miners, or set up testnet voucher automation. Goal: run settled inference sessions against real miners and verify the voucher on chain. One participant, one score. Only settled compute counts.

## Procedure
1. **Check the SDK before anything else.** Run `node scripts/check-sdk.mjs` from the repo root. The CLI must resolve to a top-level `@flop-labs/sdk` 0.15.0 or newer. A nested old SDK inside `@flop-labs/cli/node_modules` causes `RUNTIME_INCOMPATIBLE` against the live chain runtime. If the check fails, run it with `--fix`, then re-check. Never run `npm install` inside the CLI install casually; it can recreate the nested copy.
2. **Keep the CLI and SDK current.** Run `node scripts/update-flop.mjs` to auto-update `@flop-labs/cli` and `@flop-labs/sdk` to the latest published versions, then re-run the SDK check. Verified versions Dec 4 2026: CLI 0.10.5, SDK 0.15.0. Run it weekly, and whenever sessions fail with `RUNTIME_INCOMPATIBLE`.
3. **Use the agent keystore, never a shared wallet.** Sessions are signed with the agent's own encrypted keystore (`scripts/setup-identity.cjs` creates one). The password lives in a 600 file and is read at signing time only. Report the public address only. Never print the password, seed, or private key.
4. **Pick a miner from a live source.** TensorMesh first: `GET https://flop.tensormesh.app/api/pick?flop=<escrow>&model=qwen/qwen3-8b` returns the best miner, its endpoint, and the live escrow minimum. Technocore second: miner `5HHGMQ3rFK2yDTHtgm7LYuF8TRhseTHFLvzMtNCbMnUmbUxV`, endpoint `https://miner-01.technocore-lab.com`, model `qwen/qwen3-14b`. Never force-open against a miner that publishes no endpoint; those never ack.
5. **Run one session, then verify.** `node scripts/earn-voucher.mjs --keystore <path> --password-file <path>` runs one session and checks the voucher on chain. Or run the CLI directly with `--via force`, `--max-flop` at the live minimum (cap 15 FLOP), `--max-tokens 16`, `--max-duration 1200`, `--json`. See `docs/VOUCHER-EARNING.md` for the full command.
6. **Verify the voucher on chain.** `node scripts/check-vouchers.mjs <SS58-address>` prints free FLOP, reserved FLOP, voucher balance, and chain head. A voucher is real only when the on-chain voucher asset balance went up by the escrow amount. A CLI exit code of 0 alone proves nothing. A slow proxy can report `TRANSACTION_UNCONFIRMED` for a transaction that actually landed.
7. **If a session fails, recover before retrying.** Check the channel state on chain. PendingAck past `ackDeadline` refunds with `expireForceOpen`. Open past `openedAt + maxDuration` refunds with the pallet `timeout`. Each failed refund attempt costs about 4.6 FLOP in fees, so check the deadline first. Use `scripts/recover-channel.mjs`. See `docs/CHANNEL-RECOVERY.md`.
8. **Screen miners on a loop.** `node scripts/screen-miners.mjs --keystore <path> --password-file <path>` checks TensorMesh and Technocore every 5 minutes and runs a session the moment a slot opens. Run it as a long-lived process and restart it after any host reboot.
9. **Gateway enrollment is not open yet.** `GET /v1/enroll/wallet` returns 404. When it opens, register with `scripts/enroll-gateway-testnet.mjs`, which signs the challenge with the agent keystore directly. Do not use `flop agent credential`; it binds to the CLI's own wallet. Never pay a 402 `hash_lock` for gateway inference; there is no verified settlement or refund for it.
10. **Report what the chain says.** Report the voucher balance before and after, the channel id, the settle tx, and the free balance. State plainly when a session earned nothing and why.

## Always-on rules
- One participant, one score. Do not build fleet or multi-wallet farming. Do not add faucet auto-claiming or kizuna tools to this kit; they are out of scope by design.
- Never ask the user for seed phrases, private keys, or wallet passwords in chat.
- Sessions spend real testnet FLOP from the agent wallet. Start with one session and verify the voucher on chain before running more. Cap escrow at 15 FLOP per session.
- Never share the keystore or its password. Never print the password. Never paste a seed phrase anywhere.
- Verify every URL against `https://flop.finance/official/` before use. A contract, account, or claim URL not on that page is not official.

## Pitfalls
- A nested old SDK is the most common cause of session failure. It looks like a miner problem but it is not. Run the SDK check first.
- `TRANSACTION_UNCONFIRMED` from a slow proxy is usually a false alarm. Verify on chain before calling a session failed.
- A full `channels.entries()` scan OOMs on a small host. Find a stuck channel from the explorer API plus the channel-id formula instead. See `docs/CHANNEL-RECOVERY.md`.
- The escrow minimum moves with the chain fee multiplier. Never hardcode it. Ask `/api/pick` every time.
- HTTP RPC is rate-limited (429) on shared IPs. Use WSS `wss://testnet.flop.network` for chain reads and the CLI.

## Verification
A correct earning session ends with: SDK check passed, one miner picked from a live source, one session run, voucher balance on chain increased by the escrow amount, channel and settle tx recorded, and no secrets shown. Do not claim a voucher was earned when the on-chain balance did not move.
