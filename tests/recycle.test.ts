import test from 'node:test';
import assert from 'node:assert/strict';
import { RECYCLE, ownRequest, parseFootprint, recycleDue, runtimePids } from '../scripts/recycle.mjs';

test('footprint: each process in MB, shared sections and the summary left out', () => {
  const text = [
    '======================================================================',
    'workerd [1389]: 64-bit    Footprint: 2310 MB (16384 bytes per page)',
    '======================================================================',
    '  Dirty      Clean  Reclaimable    Regions    Category',
    '1949 MB        0 B          0 B       2909    app-specific tag 16',
    'Shared with workerd [1361]:',
    'workerd [1361]: 64-bit    Footprint: 118 MB (16384 bytes per page)',
    'workerd [77]: 64-bit    Footprint: 1.5 GB (16384 bytes per page)',
    'workerd [78]: 64-bit    Footprint: 512 KB (16384 bytes per page)',
    'Summary Footprint: 2428 MB',
  ].join('\n');
  assert.deepEqual(parseFootprint(text), { 1389: 2310, 1361: 118, 77: 1536, 78: 0.5 });
  assert.deepEqual(parseFootprint(''), {});
});

test('runtime processes: workerd in the server\'s process group only', () => {
  const ps = [
    '  749     1 /opt/homebrew/bin/node scripts/launch.mjs --background',
    ' 1349  1349 /opt/homebrew/bin/node ./scripts/serve.mjs --worker dist-live/server/wrangler.json',
    ' 1361  1349 /Users/x/ai-pulse-dashboard/node_modules/@cloudflare/workerd-darwin-arm64/bin/workerd serve --binary',
    ' 1389  1349 /Users/x/ai-pulse-dashboard/node_modules/@cloudflare/workerd-darwin-arm64/bin/workerd serve --binary',
    '64624 64600 /Users/x/portfolio-dashboard/node_modules/@cloudflare/workerd-darwin-arm64/bin/workerd serve --binary',
  ].join('\n');
  assert.deepEqual(runtimePids(ps, 1349), [1361, 1389]);
  assert.deepEqual(runtimePids(ps, 9999), []);
});

test('own requests: the launcher\'s news tick and health posts, colours or not', () => {
  assert.equal(ownRequest('[wrangler:info] POST /api/news 200 OK (40ms)'), true);
  assert.equal(ownRequest('[wrangler:info] \x1b[1mPOST\x1b[22m /api/health 200 OK (3ms)'), true);
  assert.equal(ownRequest('[wrangler:info] GET /api/news 200 OK (40ms)'), false);
  assert.equal(ownRequest('[wrangler:info] POST /api/refresh 200 OK (2276ms)'), false);
  assert.equal(ownRequest('[wrangler:info] POST /api/newsletter 200 OK (1ms)'), false);
  assert.equal(ownRequest('[wrangler:info] GET / 200 OK (90ms)'), false);
});

test('a restart is due only over the limit and after the quiet time', () => {
  const now = Date.parse('2026-11-26T08:00:00Z'), quiet = now - RECYCLE.quietMs, busy = now - RECYCLE.quietMs + 1;
  assert.equal(recycleDue({ mb: 2428, lastUse: quiet, now }), true);
  assert.equal(recycleDue({ mb: 2428, lastUse: busy, now }), false);
  assert.equal(recycleDue({ mb: RECYCLE.limitMb, lastUse: quiet, now }), false);
  assert.equal(recycleDue({ mb: null, lastUse: quiet, now }), false);
  assert.equal(recycleDue({ mb: 300, lastUse: quiet, now, limitMb: 256, quietMs: 0 }), true);
});
