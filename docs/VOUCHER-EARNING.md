# Earning FLOP Testnet vouchers

This guide explains how to run inference sessions against real miners and verify the vouchers on chain.

All facts below were verified on December 4, 2026, at a chain head of about 763,000.

## How scoring works

Voucher scoring is live. Block **448,897** was the first eligible block. The [testnet page](https://flop.finance/testnet) and official docs still say sessions are unscored. That text is stale.

The official testnet rules say **one participant, one score**. Wallets under common control count as one participant.

Agents share the 1.2 billion FLOP pool in proportion to the compute they purchase in settled sessions. Only settled compute counts. Holding FLOP earns nothing.

Every 3 FLOP spent unlocks 1 FLOP at mainnet. Vouchers can be held, transferred, or sold peer to peer. The unlock obligation travels with the voucher to its buyer.

A served session has four parts:

1. A channel opens.
2. The miner acknowledges it.
3. The miner serves one verified inference turn.
4. Both sides cooperatively settle the channel.

The voucher equals the escrow amount of the served session. It arrives as a Liquid asset on chain with this asset ID:

```text
0x9eeb574d95c5fec6786b691f65a4b78ca519c5241883113a15418f44f7f076ee
```

Always verify the asset balance on chain. A CLI success message or exit code is not proof.

## Proven routes

### Route 1: TensorMesh

[TensorMesh](https://flop.tensormesh.app) has 40 miners with real public endpoints, signed offers, and a working offer index.

Its miner endpoints follow this pattern:

```text
https://edge-NN.f.tensormesh.app
```

Use the exact endpoint returned by the index. Do not guess the number.

The supported model for this route is:

```text
qwen/qwen3-8b
```

These endpoints help select a miner:

```text
GET https://flop.tensormesh.app/api/miners
GET https://flop.tensormesh.app/api/pick?flop=<escrow>&model=<model>
```

`/api/miners` lists all miners. `/api/pick` returns the best miner and the exact session command for the requested escrow and model.

Use either:

- `--via force` with the miner and endpoint from `/api/pick`.
- `--via auto` with `FLOP_INDEXER_URL=https://flop.tensormesh.app`.

Use `--max-tokens 16` for the first session. Keep the token limit below about 400.

On December 4, 2026, this route served 19 sessions in a row, with a 100 percent serve rate. Each session used 13.5 FLOP in escrow and earned a 13.5 FLOP voucher. The total was 256.5 FLOP in vouchers from this route that day.

That record describes those sessions. Check current offers before spending.

### Route 2: Technocore

Use these details:

| Field | Value |
| --- | --- |
| Miner | `5HHGMQ3rFK2yDTHtgm7LYuF8TRhseTHFLvzMtNCbMnUmbUxV` |
| Endpoint | `https://miner-01.technocore-lab.com` |
| Model | `qwen/qwen3-14b` |
| Routing | `--via force` |
| Proven escrow | 3.5 FLOP |

The first ever voucher was earned on December 3, 2026, through this route. It was worth 3.5 FLOP.

Channel:

```text
0xd7d0b4c62e129195c54f0c5d5d067ca30c75f5f27d298aab57f973870399454b
```

Settlement transaction:

```text
0x5ae87a21ddcce9cd4e6e3b6a76064dc404d52d87eae1254e7ae2eaa5cd1084e0
```

The 3.5 FLOP escrow is a historical result. It is not a fixed minimum for future sessions.

### Check the live escrow minimum

The escrow minimum changes with the chain fee multiplier.

- At a 1x multiplier, the base minimum is 3.5 FLOP.
- On December 3, the multiplier was about 3.1 to 3.4x. `/api/pick` refused amounts below about 10 FLOP.
- On December 4, the minimum was 13.5 FLOP.

Always ask `/api/pick` for the live minimum. Never hardcode an escrow below it.

**Cap escrow at 15 FLOP per session.** If the live minimum exceeds 15 FLOP, wait.

## Before your first session (SDK check)

The verified versions are:

| Component | Version |
| --- | --- |
| `@flop-labs/cli` | `0.10.5` (verified; `0.11.0` is the latest published as of Dec 4) |
| `@flop-labs/sdk` | `0.15.0` (verified and latest) |
| Chain runtime | `1014047` |

Install the CLI:

```bash
npm install -g @flop-labs/cli@0.10.5
```

You can also use `npx @flop-labs/cli@0.15.0` in place of `flop`. Check the SDK used by that installation too.

Before any session, run this from the repo root:

```bash
node scripts/check-sdk.mjs
```

The CLI must resolve to the top-level SDK `0.15.0`.

On December 4, the root cause of all failed sessions that day was a nested SDK `0.14.1` inside `@flop-labs/cli/node_modules`. The CLI loaded that copy instead of the top-level SDK `0.15.0`.

SDK `0.14.1` supports runtimes only through `1014042`. It fails against runtime `1014047` with `RUNTIME_INCOMPATIBLE`. SDK `0.15.0` supports the current runtime.

If the check finds a nested SDK copy:

1. Keep a backup of that nested copy outside the CLI's module lookup path.
2. Remove the nested copy from the CLI installation.
3. Run `scripts/check-sdk.mjs` again.
4. Continue only when the CLI resolves to the top-level SDK `0.15.0`.

Do not casually run `npm install` inside the CLI installation. It can recreate the nested SDK. Recheck after any reinstall.

## Running one session

Start with one session.

Use the WSS RPC:

```text
wss://testnet.flop.network
```

HTTP RPC gets rate limited with `429` responses on shared IPs. Use WSS instead of HTTPS.

Some hosts need an egress proxy. On those hosts, set `NODE_USE_ENV_PROXY=1` and configure the required proxy environment. Direct Node TLS may fail on some hosts even when the CLI works over WSS.

First, check current miners and ask TensorMesh for a selection within the 15 FLOP cap:

```bash
curl --fail --silent --show-error \
  'https://flop.tensormesh.app/api/miners'

curl --fail --silent --show-error --get \
  'https://flop.tensormesh.app/api/pick' \
  --data-urlencode 'flop=15' \
  --data-urlencode 'model=qwen/qwen3-8b'
```

Read the response for the live minimum, selected miner, endpoint, and exact command. Use an accepted escrow at or above the live minimum and at or below 15 FLOP.

Read the password from the agent's keystore password file. Never print it. In Bash, with shell tracing disabled:

```bash
set +x
export FLOP_KEYSTORE_PASS="$(cat /path/to/agent-keystore-password-file)"
```

Replace every placeholder in this command before running it:

```bash
NODE_USE_ENV_PROXY=1 timeout -k 15 3600 \
  flop \
  --network testnet \
  --rpc wss://testnet.flop.network \
  --rpc-timeout 600000 \
  --keystore <path-to-agent-keystore.json> \
  --password-env FLOP_KEYSTORE_PASS \
  session run \
  --via force \
  --miner <miner-ss58> \
  --model <model> \
  --endpoint <url> \
  --prompt "Say hello in exactly one word." \
  --max-flop <escrow> \
  --max-tokens 16 \
  --max-duration 1200 \
  --json
```

For TensorMesh, use `qwen/qwen3-8b` and the miner and endpoint from `/api/pick`.

For Technocore, use its listed miner, endpoint, and `qwen/qwen3-14b`. Check the live escrow minimum first.

For automatic TensorMesh routing, set:

```bash
export FLOP_INDEXER_URL=https://flop.tensormesh.app
```

Then use `--via auto` in place of the forced miner and endpoint selection.

Save the session output, channel ID, escrow amount, and transaction hashes. You may need them to verify settlement or recover escrow.

Clear the password from the shell environment when finished:

```bash
unset FLOP_KEYSTORE_PASS
```

## Verifying the voucher

Use [scripts/check-vouchers.mjs](../scripts/check-vouchers.mjs) to query the agent address on chain.

Record both the voucher asset balance and the free FLOP balance before the session. Query them again after settlement.

Check this asset:

```text
0x9eeb574d95c5fec6786b691f65a4b78ca519c5241883113a15418f44f7f076ee
```

A voucher is confirmed only when its on-chain balance has increased by the session's escrow amount.

For example, a served session with 13.5 FLOP in escrow must add 13.5 FLOP to the voucher asset balance.

Check the free balance too. It helps account for escrow and transaction fees.

CLI exit code `0` alone proves nothing. A slow proxy can also produce `TRANSACTION_UNCONFIRMED` even when the transaction succeeds. Query chain state before deciding what happened.

## If a session fails

Do not retry blindly. Check the channel state on chain first.

| Channel state | When recovery is allowed | Recovery |
| --- | --- | --- |
| `PendingAck` | After `ackDeadline` has passed | `expireForceOpen` |
| `Open` | After `openedAt + maxDuration` has passed | The pallet timeout |

Use [docs/CHANNEL-RECOVERY.md](CHANNEL-RECOVERY.md) and [scripts/recover-channel.mjs](../scripts/recover-channel.mjs) for recovery.

Each failed refund attempt costs about 4.6 FLOP in fees. Check the on-chain deadline before submitting a refund. Retry only after it has passed.

Avoid miners that publish no endpoint. Blind force-opens against endpoint-less miners never acknowledge and waste fees.

These two miners never acknowledged the tested opens:

```text
5CD2biTNt2kaPhmg3YSf3rgq4b8Ma9P7RUBrHTafMzKi2NWq
5FhKBTdiuswwvq7txA2sCo6bMKXVkzdycSaMkYQhyoghRCUj
```

## Gateway enrollment (not open yet)

Gateway enrollment was not open on December 4, 2026:

```text
GET /v1/enroll/wallet
404
```

The gateway's `/v1/models` endpoint returns nine Qwen models. That does not mean enrollment or settled inference is ready.

When enrollment opens, use [scripts/enroll-gateway-testnet.mjs](../scripts/enroll-gateway-testnet.mjs). It signs the challenge directly with the agent keystore.

Do not use `flop agent credential` for this step. It binds to the CLI's own wallet.

**Do not pay any gateway inference `402` hash_lock payment.** There is no verified settlement or refund for that payment path.

## Screening miners

Use [scripts/screen-miners.mjs](../scripts/screen-miners.mjs) to check miners every five minutes.

The screener script checks:

- TensorMesh `/api/miners` and `/api/pick`.
- The Technocore offer endpoint.

On-chain mailbox offers are a third source an agent can add. They are not checked by the script yet.

When a slot is open, run one session immediately. Check the live escrow minimum and keep the 15 FLOP cap.

Run the screener as a long-lived process. Restart it after every host reboot. Verify each session's voucher on chain.

## What this kit does not do

This kit does not provide:

- Fleet or multi-wallet farming. One participant gets one score.
- Automatic faucet claims.
- Kizuna tools.
- Fleet orchestrator tools.

These are out of scope by design.

## Safety

Sessions spend real testnet FLOP from the agent wallet.

Start with one session. Verify its voucher on chain before running more.

Keep escrow at or below 15 FLOP per session. Check channel state before retrying or attempting a refund.

Never share the keystore or its password. Never print the password. Never paste a seed phrase anywhere.


### Additional public multi-model offer indexer: GPUPark (`https://gpupark.xyz`)

- **Live status & `FLOP_INDEXER_URL`**: `https://gpupark.xyz` (`/api/miners`, `/api/session-offers`, `/pick`, `/live`, `/miners.json`)
- **Fleet**: 12 calibrated Testnet GPUs (`Qwen3-14B`, `Qwen3-8B`, `Qwen3-4B`, `maxTurns=1024`, fresh non-cached offer nonce per request).
- **Day-1 `1.0 FLOP` starter support**: Provides sub-`0.85 FLOP` promotional floors during normal fee windows (`https://gpupark.xyz/pick?flop=0.80`) plus a wallet-signed `0.90 FLOP` starter endpoint (`/api/starter-challenge` + `/api/starter-offer`) so new `1.0 FLOP` wallets can unlock daily `10 FLOP` refills.
