/**
 * Sign a role pack — recompute the canonical tree hash and write
 * `pack.sig` into the pack root.
 *
 *   pnpm sign:pack
 *
 * Reads the private key from `.secrets/<pack-id>.ed25519.pem` (which
 * `generate-pack-key.mjs` wrote on first run) and the matching public
 * key from `.secrets/<pack-id>.public.pem`. Resolves the pack root
 * from a small registry below — extend the registry when adding new
 * official-author packs.
 *
 * Run it every time a role file, or any other pack file, is edited, before
 * the commit. `pnpm sign:pack:verify` checks the result, and the role-loader
 * tests fail in CI when a changed pack was not signed again.
 */

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(__dirname, '..');
const SCHEMA_URL = pathToFileURL(join(REPO, 'packages/role-schema/src/index.ts')).href;
const { signPackDirectory } = await import(SCHEMA_URL);

const PACK_ROOTS = {
  'strategia-official': join(REPO, 'role-packs/strategia-official'),
};

const packId = process.argv[2];
if (!packId || !(packId in PACK_ROOTS)) {
  console.error('Usage: tsx scripts/sign-pack.mjs <pack-id>');
  console.error(`Known pack ids: ${Object.keys(PACK_ROOTS).join(', ')}`);
  process.exit(2);
}

const packRoot = PACK_ROOTS[packId];
const privatePath = join(REPO, '.secrets', `${packId}.ed25519.pem`);
const publicPath = join(REPO, '.secrets', `${packId}.public.pem`);

let privateKey;
let publicKey;
try {
  privateKey = readFileSync(privatePath, 'utf8');
  publicKey = readFileSync(publicPath, 'utf8');
} catch (err) {
  console.error(`FAILED to read keypair: ${err.message}`);
  console.error(`Expected at: ${privatePath} + ${publicPath}`);
  console.error('Run: pnpm sign:pack:keygen');
  process.exit(1);
}

const envelope = signPackDirectory(packRoot, privateKey, publicKey);
console.log(`✓ Signed pack "${packId}"`);
console.log(`  pack root:   ${packRoot}`);
console.log(`  tree hash:   ${envelope.treeHash}`);
console.log(`  fingerprint: ${envelope.publicKeyFingerprint}`);
console.log(`  signed at:   ${envelope.signedAt}`);
console.log(`  → wrote ${join(packRoot, 'pack.sig')}`);
