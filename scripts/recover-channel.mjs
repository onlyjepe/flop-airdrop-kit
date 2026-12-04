// recover-channel.mjs
// Recover escrow from a stuck FLOP compute channel. Two cases:
//   PendingAck past its ackDeadline -> expireForceOpen
//   Open past openedAt + maxDuration -> pallet timeout
// Both cost a fee (about 4.6 FLOP per attempt on Dec 4 2026), so this script
// checks the deadline FIRST and refuses to submit before it passes.
//
// How to find a stuck channel without scanning all channels (a full
// channels.entries() scan OOMs on small hosts): get the forceOpen nonce from
// the explorer API, then recompute the channel id:
//   GET https://testnet.flopscan.io/api/accounts/<agent>/transactions?limit=60
//   Find the forceOpen extrinsic, take its nonce, and pass it here.
//   channelIdV1 = blake2_256("FLOP/COMPUTE_CHANNEL/ID" + [1] + genesisHash
//                  + agentPubkey + minerPubkey + u64le(nonce))
//
// Usage:
//   node scripts/recover-channel.mjs --agent <ss58> --miner <ss58> --nonce <u64>
//     --keystore <path> --password-file <path> [--channel <0x id>]
//   With --channel, the nonce lookup is skipped and the id is used directly.
//   With --nonce, the id is recomputed and checked on chain first.
// The keystore password is read from its file, never printed, never logged.
import { ApiPromise, HttpProvider, WsProvider } from '@polkadot/api';
import { Keyring } from '@polkadot/keyring';
import { cryptoWaitReady, decodeAddress, blake2AsU8a } from '@polkadot/util-crypto';
import { u8aConcat, u8aToHex } from '@polkadot/util';
import fs from 'node:fs';

const args = process.argv.slice(2);
const get = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
};
const agentAddr = get('--agent');
const minerAddr = get('--miner');
const nonceStr = get('--nonce');
const keystorePath = get('--keystore');
const passwordFile = get('--password-file');
let channelId = get('--channel');
if (!agentAddr || !keystorePath || !passwordFile || (!channelId && (!minerAddr || !nonceStr))) {
  console.error('Usage: node scripts/recover-channel.mjs --agent <ss58> --miner <ss58> --nonce <u64> --keystore <path> --password-file <path> [--channel <0x id>]');
  process.exit(2);
}
if (channelId && !/^0x[0-9a-fA-F]{64}$/.test(channelId)) {
  console.error('bad channel id');
  process.exit(2);
}

await cryptoWaitReady();
const wsProvider = new WsProvider('wss://testnet.flop.network', 60000);
const api = await ApiPromise.create({ provider: wsProvider, noInitWarn: true });
await api.isReady;

if (!channelId) {
  const genesisHash = api.genesisHash.toU8a();
  const agent = decodeAddress(agentAddr);
  const miner = decodeAddress(minerAddr);
  const domain = new TextEncoder().encode('FLOP/COMPUTE_CHANNEL/ID');
  const nonce = BigInt(nonceStr);
  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, nonce, true);
  const nonceBytes = new Uint8Array(view.buffer);
  channelId = u8aToHex(blake2AsU8a(u8aConcat(domain, new Uint8Array([1]), genesisHash, agent, miner, nonceBytes)));
  console.log(`recomputed channel id: ${channelId} (nonce ${nonceStr})`);
}

const head0 = await api.rpc.chain.getHeader();
const headNum = Number(head0.number.toString());
console.log(`head: ${headNum}`);

const ch = await api.query.computeChannel.channels(channelId);
if (ch.isNone) {
  console.log('channel NONE (already closed/gone). Nothing to recover.');
  await api.disconnect();
  process.exit(0);
}
const st = ch.toHuman();
const stateName = typeof st.state === 'object' ? Object.keys(st.state)[0] : String(st.state);
const openedAt = Number(String(st.openedAt).replace(/,/g, ''));
const maxDuration = Number(String(st.maxDuration ?? st.max_duration ?? 1200).replace(/,/g, ''));
console.log(`channel state=${stateName} agent=${st.agent} miner=${st.miner} escrow=${st.escrow} openedAt=${openedAt}`);

let call = null;
let deadline = null;
if (stateName === 'PendingAck') {
  const ackDeadline = Number(String(st.ackDeadline ?? st.ack_deadline ?? 0).replace(/,/g, ''));
  deadline = ackDeadline;
  console.log(`ackDeadline=${ackDeadline} (head ${headNum})`);
  if (headNum <= ackDeadline) {
    console.log(`Deadline not reached yet (${headNum} <= ${ackDeadline}). Wait, then retry. Not submitting.`);
    await api.disconnect();
    process.exit(3);
  }
  call = api.tx.computeChannel.expireForceOpen(channelId);
  console.log('Past ackDeadline: will submit expireForceOpen.');
} else if (stateName === 'Open') {
  deadline = openedAt + maxDuration;
  console.log(`timeout deadline=openedAt ${openedAt} + maxDuration ${maxDuration} = ${deadline} (head ${headNum})`);
  if (headNum <= deadline) {
    console.log(`Deadline not reached yet (${headNum} <= ${deadline}). Wait, then retry. Not submitting.`);
    await api.disconnect();
    process.exit(3);
  }
  call = api.tx.computeChannel.timeout(channelId);
  console.log('Past timeout deadline: will submit pallet timeout.');
} else {
  console.log(`State ${stateName} has no refund path in this script. Aborting.`);
  await api.disconnect();
  process.exit(3);
}

// Sign and submit over HTTP (proven pattern: signAsync + submitExtrinsic + poll).
await api.disconnect();
const httpProvider = new HttpProvider('https://testnet.flop.network/');
const httpApi = await ApiPromise.create({ provider: httpProvider, noInitWarn: true });
await httpApi.isReady;
const ks = JSON.parse(fs.readFileSync(keystorePath, 'utf8'));
const pass = fs.readFileSync(passwordFile, 'utf8').trim();
const kr = new Keyring({ type: 'sr25519', ss58Format: 42 });
const pair = kr.addFromJson(ks);
pair.decodePkcs8(pass);
console.log('signer:', pair.address, 'agent match:', st.agent === pair.address);
if (st.agent !== pair.address) {
  console.log('Signer is not the channel agent. Aborting.');
  await httpApi.disconnect();
  process.exit(3);
}
const acc = await httpApi.query.system.account(pair.address);
const nonce = Number(acc.nonce.toString());
const freeBefore = Number(BigInt(acc.data.free.toString())) / 1e18;
console.log(`nonce=${nonce} freeBefore=${freeBefore.toFixed(4)}`);
const tx = call;
const signed = await tx.signAsync(pair, { nonce, era: 0 });
const hash = await httpApi.rpc.author.submitExtrinsic(signed);
console.log('submitted tx:', hash.toString());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let closed = false;
for (let i = 0; i < 30; i++) {
  await sleep(5000);
  const cur = await httpApi.query.computeChannel.channels(channelId);
  const s = cur.isNone ? 'NONE' : JSON.stringify(cur.toHuman().state);
  console.log(`poll ${i + 1}:`, s);
  if (cur.isNone || cur.toHuman().state === 'Closed') { closed = true; break; }
}
const acc2 = await httpApi.query.system.account(pair.address);
console.log(`after free=${(Number(BigInt(acc2.data.free.toString())) / 1e18).toFixed(4)} nonce=${acc2.nonce.toString()} closed=${closed}`);
await httpApi.disconnect();
process.exit(closed ? 0 : 1);
