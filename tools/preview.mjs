// The preview (M8.8, `npm run preview`): the branch's game and a game server of its own, in one Worker on the
// workers.dev subdomain of the Cloudflare account wrangler is logged in to (`random-racing-preview`, `env.preview` in
// `server/wrangler.jsonc`). The game is built for the site's root with the preview's own address as its game server
// (`VITE_ROOM_SERVER`), then the Worker is deployed with `dist/` as its files and that address as the one allowed in.
// The live site and the live server are not touched.
//
//   npm run preview -- <subdomain>             the address is https://random-racing-preview.<subdomain>.workers.dev
//   npm run preview -- https://<address>       or the whole address; or $env:PREVIEW_SERVER instead of either
//   npm run preview -- <subdomain> --dry-run   everything but the upload: no login needed
//   npm run preview -- --local                 the same Worker on the laptop (wrangler dev), http://127.0.0.1:8789
//
// Node's own modules only. wrangler and the type check are run by their files, not through a shell, so the
// addresses reach them as they are.
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WRANGLER = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const CONFIG = 'server/wrangler.jsonc';
const NAME = 'random-racing-preview';
const LOCAL_PORT = 8789;
/** Besides its own address, the preview lets in the development server (`npm run dev`, with `dev=1&server=`). */
const ALSO_ALLOWED = ['http://127.0.0.1:5173'];

const args = process.argv.slice(2);
const local = args.includes('--local');
const dryRun = args.includes('--dry-run');
const given = args.find((arg) => !arg.startsWith('--')) ?? process.env.PREVIEW_SERVER ?? '';

const address = local ? `http://127.0.0.1:${LOCAL_PORT}` : addressOf(given);
if (address === null) {
  console.error(
    [
      'Which address? Give your workers.dev subdomain or the preview\'s whole address:',
      '  npm run preview -- <subdomain>',
      `  npm run preview -- https://${NAME}.<subdomain>.workers.dev`,
      'The subdomain is on the Cloudflare dashboard, Workers & Pages (Account details, "Subdomain").',
      'To check it all on this laptop instead: npm run preview -- --local',
    ].join('\n'),
  );
  process.exit(2);
}

const env = { ...process.env, VITE_ROOM_SERVER: address, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' };
const allowed = `ALLOWED_ORIGINS:${[address, ...ALSO_ALLOWED].join(',')}`;

console.log(`The preview at ${address}: building the game for it (dist/)...`);
// `npm run build`: the type check, then the game built for the site's root (`/`), as a Worker's files are served.
const built = spawnSync('npm run build', { cwd: ROOT, env, stdio: 'inherit', shell: true });
if (built.status !== 0) process.exit(built.status ?? 1);

if (local) {
  console.log(`\nServing the preview on this laptop: ${address}/ (Ctrl+C stops it)`);
  const dev = spawn(
    process.execPath,
    [
      WRANGLER, 'dev', '--config', CONFIG, '--env', 'preview', '--local', '--ip', '127.0.0.1', '--port', String(LOCAL_PORT),
      '--persist-to', 'server/.wrangler/preview', '--var', allowed, '--show-interactive-dev-session=false',
    ],
    { cwd: ROOT, env, stdio: 'inherit' },
  );
  dev.on('exit', (code) => process.exit(code ?? 0));
} else {
  const deploy = ['deploy', '--config', CONFIG, '--env', 'preview', '--var', allowed];
  if (dryRun) deploy.push('--dry-run');
  console.log(dryRun ? '\nChecking the deploy (--dry-run, nothing is uploaded)...' : '\nDeploying the preview...');
  const run = spawnSync(process.execPath, [WRANGLER, ...deploy], { cwd: ROOT, env, encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] });
  process.stdout.write(run.stdout ?? '');
  if (run.status !== 0) process.exit(run.status ?? 1);
  if (!dryRun) {
    // The game was built for the address given: if Cloudflare put the Worker somewhere else, its game can't make rooms.
    const shown = new RegExp(`https://${NAME}\\.[\\w-]+\\.workers\\.dev`).exec(run.stdout ?? '')?.[0];
    if (shown && shown !== address) {
      console.error(`\nThe preview went up at ${shown}, but its game was built for ${address}. Run it again with:\n  npm run preview -- ${shown}`);
      process.exit(1);
    }
    console.log(`\nThe preview is up: ${address}/  (a room: ${address}/?room=CODE)`);
  }
}

/** The preview's address from a subdomain (`tane`) or a whole address, without a trailing slash; null if neither. */
function addressOf(text) {
  const value = text.trim().replace(/\/+$/, '');
  if (value === '') return null;
  if (/^[a-z0-9-]+$/i.test(value)) return `https://${NAME}.${value.toLowerCase()}.workers.dev`;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search !== '' || url.hash !== '') return null;
    return url.origin;
  } catch {
    return null;
  }
}
