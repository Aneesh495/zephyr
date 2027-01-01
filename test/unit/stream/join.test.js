/**
 * test/unit/stream/join.test.js
 *
 * Verifies StreamJoinOperator temporal distance matching, bidirectional correlation,
 * and state eviction.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { StreamJoinOperator } from "../../../src/stream/join.js";

describe("Temporal Stream-to-Stream Equi-Join", () => {
  it("joins left and right stream events matching key within temporal bound", () => {
    const join = new StreamJoinOperator({
      joinType: "INNER",
      withinMs: 5000,
      leftKeyExtractor: (e) => e.orderId,
      rightKeyExtractor: (e) => e.orderId,
    });

    // Order event arrives at t = 1000
    const m1 = join.processLeft({ orderId: "ord-101", amount: 250, timestamp: 1000n });
    assert.strictEqual(m1.length, 0); // No shipment yet

    // Shipment event arrives at t = 3000 (diff 2000ms <= 5000ms)
    const m2 = join.processRight({ orderId: "ord-101", tracking: "TRK-999", timestamp: 3000n });
    assert.strictEqual(m2.length, 1);
    assert.strictEqual(m2[0].left.amount, 250);
    assert.strictEqual(m2[0].right.tracking, "TRK-999");
    assert.strictEqual(m2[0].timestamp, 3000n);
  });

  it("rejects matches when temporal distance exceeds within bound", () => {
    const join = new StreamJoinOperator({
      joinType: "INNER",
      withinMs: 2000, // 2s bound
      leftKeyExtractor: (e) => e.id,
      rightKeyExtractor: (e) => e.id,
    });

    join.processLeft({ id: "item-1", timestamp: 1000n });

    // Arrives at t = 5000 (diff 4000ms > 2000ms)
    const matches = join.processRight({ id: "item-1", timestamp: 5000n });
    assert.strictEqual(matches.length, 0);
  });

  it("evicts records before a nonpositive cutoff but retains the inclusive boundary", () => {
    for (const watermark of [-5n, 5n]) {
      const join = new StreamJoinOperator({ withinMs: 5 });
      const cutoff = watermark - 5n;
      for (const [key, timestamp] of [["expired", cutoff - 1n], ["boundary", cutoff]]) {
        join.processLeft({ key, timestamp });
        join.processRight({ key, timestamp });
      }

      join.evictExpired(watermark);
      assert.equal(join.leftBuffer.has("expired"), false);
      assert.equal(join.rightBuffer.has("expired"), false);
      assert.equal(join.processRight({ key: "boundary", timestamp: watermark }).length, 1);
      assert.equal(join.processLeft({ key: "boundary", timestamp: watermark }).length, 2);
    }
  });
  it("emits unmatched LEFT occurrences only after the inclusive interval closes", () => {
    const join = new StreamJoinOperator({joinType:"LEFT", withinMs:5});
    const repeated = {key:"orphan", timestamp:-10n, id:"occurrence"};
    join.processLeft(repeated);
    join.processLeft(repeated);
    assert.deepEqual(join.evictExpired(-5n), []);
    const rows=join.evictExpired(-4n);
    assert.equal(rows?.length,2);
    assert.deepEqual(rows.map(r=>[r.left,r.right,r.timestamp,r.key]),[
      [repeated,null,-10n,"orphan"],[repeated,null,-10n,"orphan"]
    ]);
    assert.deepEqual(join.evictExpired(0n),[]);
    assert.deepEqual(join.processRight({key:"orphan",timestamp:-5n}),[]);
    assert.deepEqual(join.processLeft({key:"orphan",timestamp:-4n}),[]);
    assert.deepEqual(join.evictExpired(10n),[]);
  });

  it("does not emit a null row for either arrival order or an inclusive endpoint match", () => {
    const join = new StreamJoinOperator({joinType:"LEFT", withinMs:5});
    join.processLeft({key:"a",timestamp:10n,id:"a"});
    join.processRight({key:"b",timestamp:10n});
    assert.equal(join.processLeft({key:"b",timestamp:12n,id:"b"}).length,1);
    assert.deepEqual(join.evictExpired(15n),[]);
    assert.equal(join.processRight({key:"a",timestamp:15n}).length,1);
    // The global progress marker is monotonic, and input at it is admissible.
    assert.deepEqual(join.evictExpired(14n),[]);
    assert.deepEqual(join.processLeft({key:"late",timestamp:14n}),[]);
    assert.deepEqual(join.evictExpired(30n),[]);
    assert.equal(join.leftBuffer.size,0);
  });

  it("matches an offline oracle across bounded arrival permutations and watermark sweeps", () => {
    const left=[{key:"k",timestamp:-4n,id:"L0"},{key:"k",timestamp:3n,id:"L1"},
      {key:"k",timestamp:10n,id:"L2"},{key:"z",timestamp:3n,id:"L3"}];
    const right=[{key:"k",timestamp:-1n,id:"R0"},{key:"k",timestamp:6n,id:"R1"}];
    const oracle=left.flatMap(l=>{
      const matched=right.filter(r=>r.key===l.key && (l.timestamp-r.timestamp<=3n) && (r.timestamp-l.timestamp<=3n));
      return matched.length?matched.map(r=>l.id+":"+r.id):[l.id+":null"];
    }).sort();
    const all=[...left.map(e=>["left",e]),...right.map(e=>["right",e])];
    for(let shift=0;shift<all.length;shift++){
      for(const reverse of [false,true]){
        const join=new StreamJoinOperator({joinType:"LEFT",withinMs:3});
        const events=[...all.slice(shift),...all.slice(0,shift)];
        if(reverse)events.reverse();
        const rows=events.flatMap(([side,e])=>side==="left"?join.processLeft(e):join.processRight(e));
        for(const wm of [-4n,0n,5n,13n,14n,100n])rows.push(...(join.evictExpired(wm)??[]));
        assert.deepEqual(rows.map(r=>r.left.id+":"+(r.right?.id??"null")).sort(),oracle);
      }
    }
  });

});
