import test from 'node:test';
import assert from 'node:assert/strict';
import Engine,{ScrumCompactionEngine,modelPressurePolicy,prepareCompactionInput} from "../compaction-hooks.mjs";
import NativeEngine from '@deepseek-ai/dsh-compaction-basic';

test('Scrum compaction entry extends DSH BasicCompactionEngine with local GPU pressure and KV-safe pipeline',()=>{
 assert.equal(Engine,ScrumCompactionEngine);
 assert.equal(Object.getPrototypeOf(Engine),NativeEngine);
 assert.equal(Engine.prototype.compactNow,NativeEngine.prototype.compactNow);
 assert.equal(typeof Engine.prototype.summarize,'function');
 assert.equal(typeof Engine.prototype.compactIfNeeded,'function');
 assert.equal(typeof modelPressurePolicy,'function');
 assert.equal(typeof prepareCompactionInput,'function');
});
