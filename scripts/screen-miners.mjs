// screen-miners.mjs
// Screen FLOP Testnet miners every few minutes and run a voucher session
// the moment a slot opens. This is the automation loop for voucher earning:
// check, then earn, then check again.
//
// Sources screened:
//   - TensorMesh https://flop.tensormesh.app/api/miners (acceptingNow count)
//     and /api/pick (best miner + live escrow minimum)
//   - Technocore offer endpoint (https://miner-01.technocore-lab.com/offer)
//   - On-chain mailbox offers are a third source; this script does not query
//     them (see docs/VOUCHER-EARNING.md).
//
// Usage:
//   node scripts/screen-miners.mjs --keystore <path> --password-file <path>
//     [--interval-minutes 5] [--max-sessions 0] [--escrow-cap 15]
//     [--log <path>]
//   --max-sessions 0 means run until stopped. Each session is one
//   earn-voucher run; between sessions the script sleeps --interval-minutes.
//   Run it as a long-lived process (nohup, systemd, or a container).
//   Restart it after any host reboot.
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const get = (flag, def = null) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : def;
};
const keystore = get('--keystore');
const passwordFile = get('--password-file');
const intervalMin = Number(get('--interval-minutes', '5'));
const maxSessions = Number(get('--max-sessions', '0'));
const escrowCap = get('--escrow-cap', '15');
const logPath = get('--log', null);
if (!keystore || !passwordFile) {
  console.error('Usage: node scripts/screen-miners.mjs --keystore <path> --password-file <path> [--interval-minutes 5] [--max-sessions 0] [--escrow-cap 15] [--log <path>]');
  process.exit(2);
}
const here = dirname(fileURLToPath(import.meta.url));

function log(...a) {
  const line = `${new Date().toISOString()} ${a.join(' ')}`;
  console.log(line);
  if (logPath) appendFileSync(logPath, line + '\n');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tensorMeshOpen() {
  try {
    const res = await fetch('https://flop.tensormesh.app/api/miners', { signal: AbortSignal.timeout(30000) });
    if (!res.ok) return { open: false, reason: `miners HTTP ${res.status}` };
    const data = await res.json();
    const list = Array.isArray(data) ? data : (data.miners ?? []);
    const accepting = list.filter((m) => m.acceptingNow === true || m.accepting === true).length;
    return { open: accepting > 0, reason: `${accepting}/${list.length} acceptingNow` };
  } catch (e) {
    return { open: false, reason: `miners fetch failed: ${e.message}` };
  }
}

async function technocoreOpen() {
  try {
    const res = await fetch('https://miner-01.technocore-lab.com/offer', { signal: AbortSignal.timeout(15000) });
    return { open: res.ok, reason: res.ok ? 'offer endpoint responding' : `offer HTTP ${res.status}` };
  } catch (e) {
    return { open: false, reason: `offer fetch failed: ${e.message}` };
  }
}

let sessions = 0;
let earned = 0;
log(`SCREEN START keystore=${keystore} interval=${intervalMin}m escrowCap=${escrowCap} maxSessions=${maxSessions || 'unlimited'}`);
for (;;) {
  const tm = await tensorMeshOpen();
  const tc = await technocoreOpen();
  log(`check: TensorMesh ${tm.reason}; Technocore ${tc.reason}`);
  if (tm.open || tc.open) {
    log('SLOT OPEN. Running one voucher session...');
    const run = spawnSync('node', [
      join(here, 'earn-voucher.mjs'),
      '--keystore', keystore,
      '--password-file', passwordFile,
      '--escrow-cap', String(escrowCap),
    ], { encoding: 'utf8', timeout: 3600000, maxBuffer: 10 * 1024 * 1024 });
    const out = (run.stdout || '') + (run.stderr || '');
    sessions++;
    const m = out.match(/VOUCHER EARNED: \+([\d.]+)/);
    if (run.status === 0 && m) {
      earned += Number(m[1]);
      log(`SESSION ${sessions} EARNED +${m[1]} (total earned this run: ${earned})`);
    } else {
      log(`SESSION ${sessions} no voucher (exit ${run.status}). Tail: ${out.slice(-300)}`);
    }
    if (maxSessions > 0 && sessions >= maxSessions) {
      log(`SCREEN END: ${sessions} sessions, ${earned} FLOP earned.`);
      process.exit(0);
    }
  } else {
    log('No slot open. Waiting.');
  }
  await sleep(intervalMin * 60 * 1000);
}
