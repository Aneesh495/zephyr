import { Lexer } from "../src/sql/lexer.js";
import { Parser } from "../src/sql/parser.js";
import { QueryOptimizer } from "../src/sql/optimizer.js";
import { TumblingWindowAssigner, SlidingWindowAssigner, WindowStateManager } from "../src/stream/window.js";
import { BoundedOutOfOrderWatermarkGenerator } from "../src/stream/watermark.js";

export const defaultQuery = "SELECT symbol, COUNT(*) AS trade_count, AVG(price) AS avg_price\nFROM trades\nWHERE price > 100 AND status = 'FILLED'\nGROUP BY symbol, WINDOW(TUMBLING, SIZE 5 SECONDS)\nEMIT CHANGES;";
export const fixture = Object.freeze([
  {timestamp:1000, symbol:"A", price:105},
  {timestamp:2200, symbol:"B", price:80},
  {timestamp:6500, symbol:"A", price:120},
  {timestamp:3100, symbol:"A", price:96},
  {timestamp:8500, symbol:"B", price:115},
  {timestamp:12200, symbol:"A", price:118},
  {timestamp:9000, symbol:"B", price:103},
  {timestamp:18500, symbol:"A", price:126}
].map(Object.freeze));
export function compileQuery(query) {
  if (typeof query !== "string" || query.length > 8192) throw new RangeError("Enter a query of at most 8,192 characters.");
  const tokens = new Lexer(query).tokenize();
  const ast = new Parser(tokens).parse();
  const plan = new QueryOptimizer().optimize(ast);
  return { ast, plan: {...plan, requiredColumns:[...plan.requiredColumns]} };
}
export function newReplay({sizeMs=5000,latenessMs=2000,advanceMs=0}={}) {
  if (![sizeMs,latenessMs,advanceMs].every(Number.isSafeInteger) || sizeMs<1000 || sizeMs>10000 || latenessMs<0 || latenessMs>5000 || advanceMs<0 || advanceMs>sizeMs || (advanceMs>0&&advanceMs<1000)) throw new RangeError("Unsupported replay settings.");
  const windows = new WindowStateManager(advanceMs ? new SlidingWindowAssigner(sizeMs, advanceMs) : new TumblingWindowAssigner(sizeMs));
  const watermarks = new BoundedOutOfOrderWatermarkGenerator({maxOutOfOrdernessMs:latenessMs});
  const events=[], closed=[];
  let cursor=0, late=0, accepted=0;
  function view(entry) {
    return {symbol:entry.key,start:Number(entry.window.start),end:Number(entry.window.end),count:entry.events.length,average:entry.events.reduce((sum,event)=>sum+event.price,0)/entry.events.length};
  }
  function snapshot() {
    return {cursor,total:fixture.length,accepted,late,watermark:Number(watermarks.currentWatermark),closed:closed.map(view),active:[...windows.activeWindows.values()].map(view),events:[...events]};
  }
  function step() {
    if(cursor>=fixture.length)return snapshot();
    const event=fixture[cursor++];
    const result=watermarks.onEvent(event);
    let assignments=[];
    if(result.isLate)late++;
    else {accepted++;assignments=windows.addEvent(event.symbol,event).map(w=>[Number(w.start),Number(w.end)]);}
    const watermark=watermarks.generateWatermark();
    closed.push(...windows.advanceWatermark(watermark.timestamp));
    events.push({...event, disposition:result.isLate?"Late · side output":"Accepted",watermark:Number(watermark.timestamp),assignments});
    return snapshot();
  }
  return {step,snapshot,all(){while(cursor<fixture.length)step();return snapshot();}};
}
