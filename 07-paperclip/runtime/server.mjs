import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const [origin, profile] = process.argv.slice(2);
const home = process.env.HOME;
const root = process.cwd();
const source = path => import(root + '/src/' + path + '.ts');
const record = event => process.stdout.write('OmniMuse ' + event + '\n');
// The upstream banner may include operator-only information.
console.log = console.info = console.warn = console.error = () => {};
let stage = 'configuration';
let stopping = false;
let server;
async function stop() {
  stopping = true;
  if (!server) return;
  try {
    await server.shutdown();
    record('stopped');
    process.exit(0);
  } catch { process.exit(1); }
}
process.stdin.once('end', stop).resume();
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.host, '127.0.0.1:18549');
assert.equal(url.pathname, '/paperclip');
const publicURL = 'https://muse.omnikit.dpdns.org';
Object.assign(process.env, {
  NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '18543',
  PAPERCLIP_HOME: home + '/paperclip', PAPERCLIP_CONFIG: home + '/paperclip/config.json',
  PAPERCLIP_INSTANCE_ID: 'omnimuse', PAPERCLIP_LOG_LEVEL: 'silent',
  PAPERCLIP_DEPLOYMENT_MODE: 'authenticated', PAPERCLIP_DEPLOYMENT_EXPOSURE: 'public',
  PAPERCLIP_AUTH_DISABLE_SIGN_UP: 'true', PAPERCLIP_AUTH_BASE_URL_MODE: 'explicit',
  PAPERCLIP_PUBLIC_URL: publicURL, BETTER_AUTH_TRUSTED_ORIGINS: origin,
  PAPERCLIP_ALLOWED_HOSTNAMES: new URL(origin).hostname,
  PAPERCLIP_TELEMETRY_DISABLED: '1', PAPERCLIP_DB_BACKUP_ENABLED: 'false',
  PAPERCLIP_MIGRATION_AUTO_APPLY: 'false', SERVE_UI: 'true', PAPERCLIP_UI_DEV_MIDDLEWARE: 'false'
});
try {
  const ready = home + '/ready';
  if (!existsSync(ready)) {
    stage = 'initial database';
    const dbkit = await import(root + '/../packages/db/src/index.ts');
    const adminURL = new URL('/postgres', url);
    await dbkit.ensurePostgresDatabase(adminURL.href, 'paperclip');
    await dbkit.applyPendingMigrations(url.href);
    const db = dbkit.createDb(url.href, { maxConnections: 5 });
    stage = 'isolated company';
    assert.equal((await db.select({ id: dbkit.companies.id }).from(dbkit.companies)).length, 0);
    const { loadConfig } = await source('config');
    const cfg = loadConfig();
    assert(cfg.authDisableSignUp && cfg.authPublicBaseUrl === publicURL);
    const { createBetterAuthInstance } = await source('auth/better-auth');
    const { accessService } = await source('services/access');
    const { instanceSettingsService } = await source('services/instance-settings');
    const password = process.env.OMNIMUSE_OPERATOR_PASSWORD ||
      (profile === 'test' ? randomBytes(32).toString('hex') : undefined);
    assert(password?.length >= 16);
    // This instance never listens. Only the production instance with registration disabled is served.
    const seed = createBetterAuthInstance(db, { ...cfg, authDisableSignUp: false }, [origin]);
    const { user } = await seed.api.signUpEmail({
      body: { email: 'operator@example.test', password, name: 'Muse Operator' }
    });
    const access = accessService(db);
    const owner = randomUUID();
    await db.insert(dbkit.authUsers).values({ id: owner, name: 'Uncredentialed bootstrap',
      email: 'bootstrap@example.test', createdAt: new Date(), updatedAt: new Date() });
    await access.promoteInstanceAdmin(owner);
    const companyId = randomUUID();
    await db.insert(dbkit.companies).values({ id: companyId, name: 'OmniMuse Trial',
      issuePrefix: 'OMT', requireBoardApprovalForNewAgents: true });
    await access.ensureMembership(companyId, 'user', user.id, 'owner', 'active');
    await access.ensureRoleDefaultGrants(companyId, user.id, 'owner', user.id);
    assert.equal(await access.isInstanceAdmin(user.id), false);
    await instanceSettingsService(db).updateExperimental({ enableMuse: true, enableNativeRunner: true });
    await dbkit.closeRegisteredClients();
    writeFileSync(ready, companyId + '\n', { flag: 'wx', mode: 0o600 });
    record('initialized');
  }
  delete process.env.OMNIMUSE_OPERATOR_PASSWORD;
  stage = 'native server';
  const { startServer } = await source('index');
  server = await startServer();
  assert.equal(server.listenPort, 18543);
  assert.equal(server.host, '127.0.0.1');
  record('ready');
  if (stopping) await stop();
} catch (error) {
  // Do not forward an exception message, SQL, paths containing arguments, or a stack.
  const code = /^[A-Z_0-9]{1,40}$/.test(error.code) ? error.code : 'FAILED';
  record(stage + ' ' + code);
  process.exit(1);
}
