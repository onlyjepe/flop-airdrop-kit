// faucet-claim-browser.cjs
// Claim devnet/test FLOP through the faucet WEB UI (browser), not the CLI/API.
// This mirrors the exact flow a human uses: open faucet, fill the address field,
// click the grant button, read the result. No API key, no CLI RPC probe.
//
// USAGE
//   npm install puppeteer-core
//   CHROME_PATH=/path/to/chrome node scripts/faucet-claim-browser.cjs <SS58_ADDRESS> [FAUCET_URL]
//
// Default faucet: https://faucet.flop.network (devnet). Verify the URL against
// the project's official links page before use. NEVER paste a seed, mnemonic,
// password or private key into this script or chat.
//
// NOTE: devnet faucet grants carry NO airdrop weight. Only settled inference
// spend on the real Testnet counts. See docs/SAFETY.md.

const puppeteer = require('puppeteer-core');
const ADDR = process.argv[2];
const FAUCET = process.argv[3] || 'https://faucet.flop.network';
const CHROME = process.env.CHROME_PATH || '/usr/bin/chromium';

if (!ADDR) {
  console.error('Usage: node faucet-claim-browser.cjs <SS58_ADDRESS> [FAUCET_URL]');
  process.exit(2);
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));

  await page.goto(FAUCET, { waitUntil: 'networkidle2', timeout: 45000 });
  await page.waitForSelector('#addr', { timeout: 15000 });
  await new Promise(r => setTimeout(r, 2500)); // let chain/health UI settle

  const before = await page.evaluate(() => ({
    button: document.getElementById('go')?.textContent,
    modeQuickActive: document.getElementById('mode-quick')?.className.includes('active'),
  }));
  console.log('BEFORE', JSON.stringify(before));

  await page.click('#addr', { clickCount: 3 });
  await page.type('#addr', ADDR);
  const filled = await page.$eval('#addr', el => el.value);
  if (filled.trim() !== ADDR.trim()) throw new Error('address fill mismatch');
  console.log('FILLED', filled);

  await page.click('#go');
  let result;
  try {
    await page.waitForFunction(() => {
      const o = document.querySelector('.out');
      return o && (o.className.includes('ok') || o.className.includes('err'));
    }, { timeout: 30000 });
    result = await page.evaluate(() => {
      const o = document.querySelector('.out');
      return { ok: o.className.includes('ok'), text: o.innerText };
    });
  } catch (e) {
    result = { ok: false, text: 'no result within 30s' };
  }
  console.log('RESULT', JSON.stringify(result));
  if (errs.length) console.log('PAGE_ERRORS', JSON.stringify(errs.slice(0, 5)));
  await browser.close();
  process.exit(result.ok ? 0 : 1);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
