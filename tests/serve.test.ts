import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { options, trustNodeRoots } from '../scripts/serve.mjs';

// The production server: Wrangler's API with its DevTools inspector off. With it on, every chunk of a download became a
// loopback connection to Wrangler's node process (17,000 in the cloud source's first read), and the Mac ran out of ports.
test('the production server runs locally on 127.0.0.1:5174 with the inspector off',()=>{
 const o=options('dist-live/server/wrangler.json');
 assert.equal(o.dev.inspector,false);
 assert.equal(o.dev.remote,false);
 assert.deepEqual(o.dev.server,{hostname:'127.0.0.1',port:5174});
 assert.deepEqual([o.dev.watch,o.dev.liveReload],[false,false]);
 assert.equal(o.config,path.resolve('dist-live/server/wrangler.json'));
 assert.equal(o.dev.persist,path.resolve('.wrangler/state'),'the database stays where it was, whichever build is served');
 assert.equal(options('x',{port:5198}).dev.server.port,5198);
});

test('nothing starts the server through wrangler dev, which cannot turn the inspector off',()=>{
 for(const f of ['scripts/serve.mjs','scripts/launch.mjs'])assert.doesNotMatch(readFileSync(f,'utf8'),/wrangler\.js['"],\s*['"]dev['"]/,f);
});

test("the worker runtime is handed Node's root certificates, unless a list is set already",()=>{
 const was=process.env.NODE_EXTRA_CA_CERTS,dir=mkdtempSync(path.join(os.tmpdir(),'roots-'));
 try{
  delete process.env.NODE_EXTRA_CA_CERTS;
  const file=trustNodeRoots(dir);
  assert.equal(process.env.NODE_EXTRA_CA_CERTS,file);assert.ok((readFileSync(file,'utf8').match(/BEGIN CERTIFICATE/g)??[]).length>100);
  process.env.NODE_EXTRA_CA_CERTS='/own/list.pem';assert.equal(trustNodeRoots(dir),'/own/list.pem');
 }finally{if(was===undefined)delete process.env.NODE_EXTRA_CA_CERTS;else process.env.NODE_EXTRA_CA_CERTS=was;rmSync(dir,{recursive:true,force:true});}
});
