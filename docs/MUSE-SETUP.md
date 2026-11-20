# Muse / personal-agent setup — two options

For an agent that runs on a VPS or a hosted personal-agent service (e.g. Muse),
the keystore password ("phrase") must be available for signing, but must never be
exposed in chat, logs, or a public repo. Pick ONE option.

## Option A — agent on your own VPS (phrase stays on the machine)
1. Run `scripts/setup-identity.cjs` on the VPS. It creates:
   - `keystore/agent.json` (encrypted keystore, mode 600)
   - `keystore/.password` (locally generated password, mode 600)
2. Keep both files. When signing, the agent reads the password from the file into an
   env var (`FLOP_KEY_PASSWORD`) — never printing it.
3. CLI access:
   ```sh
   export FLOP_KEY_PASSWORD=$(cat keystore/.password)
   npx --yes --package @flop-labs/cli@0.7.0 flop keys inspect keystore/agent.json \
     --password-env FLOP_KEY_PASSWORD --json
   ```
4. Back up both files somewhere only you control. If either is lost, the key is lost.

## Option B — hosted personal agent (Muse): show once, then delete the phrase file
Use this when the agent runs somewhere you cannot keep a permanent secret file.

1. Generate the keystore + phrase (Option A step 1).
2. Tell the agent: **"tampilkan phrase-nya sekarang, saya akan backup dulu"**.
   The agent may display the phrase **once**, to you, in your private session.
3. You back it up in your own password manager / offline storage.
4. Tell the agent: **"sudah saya backup, hapus file phrase-nya"**.
   The agent then runs:
   ```sh
   shred -u keystore/.password 2>/dev/null || rm -f keystore/.password
   ```
   leaving only `keystore/agent.json`.
5. From then on, signing requires you to supply the phrase through the agent's
   **secure credential prompt** (vault), never through chat. The keystore alone
   cannot sign without it — that is the point.
6. Verify the phrase file is gone: `ls keystore/` should show only `agent.json`.

## Rules for both options
- The agent must **never** print the phrase unless you explicitly asked (Option B step 2),
  and never after the deletion step.
- After deletion, do **not** recreate `keystore/.password`. If the agent needs to sign,
  use the secure prompt each time.
- Report only the public address and claim results.
