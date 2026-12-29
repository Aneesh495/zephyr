import test from "node:test";
import assert from "node:assert/strict";
import {compileQuery,defaultQuery,newReplay} from "../web/workbench.js";
import {Lexer} from "../src/sql/lexer.js";
import {Parser} from "../src/sql/parser.js";
import {QueryOptimizer} from "../src/sql/optimizer.js";

test("browser planner uses real native parse and optimize, including nondefault SQL",()=>{
  const q="SELECT device, SUM(value) AS total FROM sensors WHERE value > 42 GROUP BY device, WINDOW(TUMBLING, SIZE 2 SECONDS) EMIT FINAL;";
  const direct=new QueryOptimizer().optimize(new Parser(new Lexer(q).tokenize()).parse());
  const {plan}=compileQuery(q);
  assert.deepEqual(plan,{...direct,requiredColumns:[...direct.requiredColumns]});
  assert.equal(plan.source,"sensors");assert.equal(plan.window.sizeMs,2000);
  assert.equal(plan.aggregations[0].func,"SUM");assert.equal(plan.emitMode,"FINAL");
  assert.notDeepEqual(plan,compileQuery(defaultQuery).plan);
  assert.throws(()=>compileQuery("SELECT FROM"),/Unexpected expression token/);
  assert.throws(()=>compileQuery("x".repeat(8193)),/8,192/);
});
test("native watermark and tumbling replay routes late events and leaves final window open",()=>{
  const r=newReplay();
  assert.equal(r.snapshot().cursor,0);
  r.step();r.step();r.step();
  assert.equal(r.snapshot().watermark,4500);
  assert.equal(r.step().late,1);
  const s=r.all();
  assert.deepEqual([s.cursor,s.accepted,s.late,s.watermark,s.closed.length,s.active.length],[8,6,2,16500,5,1]);
  assert.deepEqual(s.active[0],{symbol:"A",start:15000,end:20000,count:1,average:126});
  assert.deepEqual(r.step(),s);
});
test("sliding and lateness controls change actual window assignments",()=>{
  const s=newReplay({sizeMs:2000,latenessMs:0,advanceMs:1000}).all();
  assert.deepEqual([s.watermark,s.closed.length,s.active.length],[18500,10,2]);
  assert.deepEqual(s.events[0].assignments,[[1000,3000],[0,2000]]);
  const late=newReplay({latenessMs:5000}).all();
  assert.ok(late.accepted>6);
  assert.throws(()=>newReplay({advanceMs:1}),RangeError);
});
