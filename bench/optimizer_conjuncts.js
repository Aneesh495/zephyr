/** Isolated paired measurement of top-level conjunct preparation. */
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { BinaryOpNode, IdentifierNode, LiteralNode, QueryNode } from "../src/sql/ast.js";
import { QueryOptimizer } from "../src/sql/optimizer.js";

const optimizer = new QueryOptimizer();
function legacySplit(node) {
  return node instanceof BinaryOpNode && node.operator === "AND"
    ? [...legacySplit(node.left), ...legacySplit(node.right)] : [node];
}
function legacy(query) {
  const columns = new Set();
  const folded = optimizer._foldConstants(query.where);
  optimizer._extractColumns(folded, columns);
  return {pushedPredicates: legacySplit(folded), requiredColumns: columns};
}
function current(query) { return optimizer.optimize(query); }
function fixture(n) {
  const leaves = Array.from({length:n}, (_, i) =>
    new BinaryOpNode(new IdentifierNode("c" + i % 31), ">",
      new BinaryOpNode(new LiteralNode(i, "NUMBER"), "+", new LiteralNode(2, "NUMBER"))));
  return new QueryNode({from:"events", where:leaves.reduce((a,b)=>new BinaryOpNode(a,"AND",b))});
}
const median = a => [...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
for (const [n, iterations] of [[1, 500], [8, 100], [1024, 8]]) {
  const query = fixture(n);
  const a = legacy(query), b = current(query);
  assert.deepEqual(a.pushedPredicates,b.pushedPredicates);
  assert.deepEqual([...a.requiredColumns],[...b.requiredColumns]);
  const measure = fn => {const start = performance.now(); for(let i=0;i<iterations;i++)fn(query); return (performance.now()-start)/iterations;};
  for(let i=0;i<3;i++){measure(legacy);measure(current);}
  const oldTimes=[],newTimes=[];
  for(let i=0;i<9;i++){
    if(i%2){newTimes.push(measure(current));oldTimes.push(measure(legacy));}
    else{oldTimes.push(measure(legacy));newTimes.push(measure(current));}
  }
  console.log(JSON.stringify({conjuncts:n, repetitions:iterations, samples:9,
    priorMs:median(oldTimes), currentMs:median(newTimes),
    priorIntermediateLeafCopies:n===1?0:n*(n+1)/2-1, currentLeafAppends:n}));
}
