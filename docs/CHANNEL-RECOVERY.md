# Channel recovery

A session can die mid-flight: the host restarts, the CLI is killed, the miner never acks. The escrow stays locked in the channel until you refund it. This guide shows how to find the channel and get the FLOP back.

## The two stuck states

A compute channel has two states that need a refund:

- **PendingAck**: the channel was force-opened but the miner never acked. Refund with `expireForceOpen`, but only after the `ackDeadline` block has passed.
- **Open**: the miner acked but no turn was served, or the session died after the ack. Refund with the pallet `timeout`, but only after `openedAt + maxDuration` has passed.

Each failed refund attempt costs a fee (about 4.6 FLOP on Dec 4 2026). Check the deadline first. Never submit before it passes.

## Finding the channel id without a full scan

A full `channels.entries()` scan is unusable on a small host. It OOMs at a 2 GB heap and times out on RPC at 4 GB. Use the explorer instead.

1. Get the forceOpen nonce from the explorer API:
   `GET https://testnet.flopscan.io/api/accounts/<agent-ss58>/transactions?limit=60`
   Find the `forceOpen` extrinsic. Take its nonce. (The explorer sometimes returns `{"error":"Era-T reader unavailable"}`. Retry.)
2. Recompute the channel id:
   `channelIdV1 = blake2_256("FLOP/COMPUTE_CHANNEL/ID" + [1] + genesisHash + agentPubkey + minerPubkey + u64le(nonce))`
   FLOP testnet genesis hash: `0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800`
   The `forceOpen` parameter order is: miner, modelHash, measuredRoot, decodePolicyHash, precision, agentKey, sla, escrow, nonce.
3. Query that one channel on chain to confirm its state.

`scripts/recover-channel.mjs` does all three steps. It takes the nonce and recomputes the id, or takes a channel id directly with `--channel`.

## Refunding

```sh
node scripts/recover-channel.mjs --agent <ss58> --miner <ss58> --nonce <u64> \
  --keystore <path-to-agent-keystore.json> --password-file <path-to-password-file>
```

Or, if you already know the channel id:

```sh
node scripts/recover-channel.mjs --agent <ss58> \
  --channel 0x<b64-hex-channel-id> \
  --keystore <path-to-agent-keystore.json> --password-file <path-to-password-file>
```

The script refuses to submit before the deadline. It signs over HTTP with `signAsync` plus `author.submitExtrinsic`, then polls the channel state until it reads Closed or the poll limit is hit.

## Worked examples (Dec 4 2026)

- A force-opened Technocore channel left in PendingAck, escrow 3.5 FLOP, openedAt block 728,129, ackDeadline 728,729. `expireForceOpen` tx `0x9f6c6faf639c10cc27d83f7ec8165fc169dffebbea08911a0e3cd4d4c0d37c58` closed it. Free balance went 913.34 to 916.81 (3.47 recovered after fees).
- A TensorMesh channel left Open, escrow 13.5 FLOP, openedAt block 761,625, maxDuration 1200 blocks, deadline block 762,825. The first timeout attempt failed because the deadline had not passed yet (fee about 4.6 FLOP, channel still Open). Retried after the head passed 762,825. `timeout` tx `0x4483fc30498c2aebdd25d6732cb8f7ab7f1bed6d2a6d3b2d3427824c1bb0da54` closed it. Free balance went 664.54 to 675.27 (10.73 recovered of 13.5 escrow).
- A mailbox session channel left Open was refunded the same way and the refund was confirmed on chain.

## Rules

- Verify the channel state on chain before you submit anything.
- Submit only after the deadline. A too-early attempt burns the fee and changes nothing.
- Confirm the channel reads Closed after the refund. Check the free balance moved up.
- If the refund transaction is submitted but the channel is still Open after 30 polls, wait for the next deadline window and retry once. Do not hammer it.
