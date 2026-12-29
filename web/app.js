import {compileQuery,defaultQuery,newReplay,fixture} from "./workbench.js";
const $=id=>document.getElementById(id);
function compile() {
  $("compileStatus").textContent="";
  $("planOutput").textContent=""; $("astOutput").textContent=""; $("planStages").replaceChildren();
  try {
    const {ast,plan}=compileQuery($("sqlInput").value);
    $("compileStatus").textContent="Compiled locally with the original Zephyr optimizer.";
    const labels=[["SOURCE",plan.source]];
    if(plan.joinPlan)labels.push(["JOIN",plan.joinPlan.target]);
    if(plan.pushedPredicates.length)labels.push(["FILTER",plan.pushedPredicates.length+" predicate(s)"]);
    if(plan.window)labels.push(["WINDOW",plan.window.windowType]);
    if(plan.isAggregate)labels.push(["AGGREGATE",plan.aggregations.map(a=>a.func).join(", ")||"GROUP"]);
    labels.push(["EMIT",plan.emitMode]);
    for(const [name,value] of labels) {
      const div=document.createElement("div"), label=document.createElement("small"), detail=document.createElement("strong");
      label.textContent=name;detail.textContent=value;div.append(label,detail);$("planStages").append(div);
    }
    $("planOutput").textContent=JSON.stringify(plan,null,2);
    $("astOutput").textContent=JSON.stringify(ast,null,2);
  } catch(error) { $("compileStatus").textContent="Query rejected: "+error.message; }
}
let replay;
function row(vals) { const tr=document.createElement("tr");for(const value of vals){const td=document.createElement("td");td.textContent=String(value);tr.append(td);}return tr; }
function render(s) {
  $("count").textContent=s.cursor+" / "+s.total;
  $("watermark").textContent=s.watermark+" ms";
  $("accepted").textContent=s.late+" / "+s.accepted;
  $("closedCount").textContent=s.closed.length;
  $("eventRows").replaceChildren(...fixture.map((event,i)=>{
    const r=s.events[i];return row([i+1,event.timestamp,event.symbol,event.price,r?r.watermark:"—",r?r.disposition:"Pending"]);
  }));
  $("windowRows").replaceChildren(...s.closed.map(w=>row([w.symbol,w.start+"–"+w.end,w.count,w.average.toFixed(2),"Closed"])),...s.active.map(w=>row([w.symbol,w.start+"–"+w.end,w.count,w.average.toFixed(2),"Open"])));
  $("step").disabled=$("run").disabled=s.cursor===s.total;
}
function reset(){replay=newReplay({sizeMs:Number($("size").value),latenessMs:Number($("lateness").value),advanceMs:Number($("advance").value)});render(replay.snapshot());}
$("btnCompile").addEventListener("click",compile);
$("sqlInput").value=defaultQuery;compile();
for(const id of ["size","lateness","advance"])$(id).addEventListener("change",reset);
$("reset").addEventListener("click",reset);
$("step").addEventListener("click",()=>render(replay.step()));
$("run").addEventListener("click",()=>render(replay.all()));
reset();
