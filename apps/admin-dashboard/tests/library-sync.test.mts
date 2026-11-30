import test from 'node:test';
import assert from 'node:assert/strict';
import { subscribeLibraryChanges } from '../../../shared/library-sync.ts';

test('bursts coalesce, in-flight refreshes serialize, and cleanup stops updates', async context => {
  context.mock.timers.enable({apis:['setTimeout','setInterval']});
  const callbacks: Array<() => void> = [];
  let removed = false, calls = 0;
  let finish: (() => void) | undefined;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {configurable:true,value:{hidden:false,addEventListener(){},removeEventListener(){}}});
  const channel = {on(_event: string, _filter: unknown, callback: () => void) { callbacks.push(callback); return channel; }, subscribe() { return channel; }};
  const cleanup = subscribeLibraryChanges({channel:() => channel,removeChannel:() => {removed=true;}}, async () => {
    calls++;
    await new Promise<void>(resolve => { finish=resolve; });
  });
  try {
    callbacks[0](); callbacks[1](); callbacks[2]();
    context.mock.timers.tick(300);
    assert.equal(calls,1);
    callbacks[0](); context.mock.timers.tick(300);
    assert.equal(calls,1);
    finish!(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    context.mock.timers.tick(300);
    assert.equal(calls,2);
    cleanup(); finish!(); callbacks[0](); context.mock.timers.tick(60000);
    assert.equal(calls,2);
    assert.equal(removed,true);
  } finally {
    cleanup();
    if (original) Object.defineProperty(globalThis,'document',original);
    else Reflect.deleteProperty(globalThis,'document');
  }
});
