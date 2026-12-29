import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
const root=new URL("../build/pages/",import.meta.url);
const prefix="/zephyr/";
const production=process.argv.includes("--production");
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,"http://localhost").pathname;
  if(!path.startsWith(prefix))return res.writeHead(404).end();
  const name=path.slice(prefix.length)||"index.html";
  if(!/^(?:src\/(?:sql|stream)\/)?[a-z.-]+$/.test(name))return res.writeHead(404).end();
  try {const bytes=await readFile(new URL(name,root));const ext=name.split(".").at(-1);res.writeHead(200,{"content-type":({html:"text/html",js:"text/javascript",css:"text/css"})[ext]||"application/octet-stream"}).end(bytes);}
  catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin=production?"https://aneesh495.github.io":"http://127.0.0.1:"+server.address().port;
let browser;
try {
  if(production) {
    const expected=await readFile(new URL("app.js",root));
    let match=false;
    for(let i=0;i<6&&!match;i++){
      const response=await fetch(origin+prefix+"app.js",{cache:"no-store",signal:AbortSignal.timeout(10000)}).catch(()=>null);
      match=response?.ok===true&&expected.equals(Buffer.from(await response.arrayBuffer()));
      if(!match&&i<5)await new Promise(resolve=>setTimeout(resolve,5000));
    }
    assert.equal(match,true,"hosted application must match tested revision");
  }
  browser=await chromium.launch({headless:true});
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
    const page=await browser.newPage({viewport});
    const errors=[],requests=[];
    page.on("pageerror",error=>errors.push(error.message));
    page.on("response",r=>{if(r.status()>=400)errors.push(r.status()+" "+r.url());});
    await page.route("**/*",r=>{if(r.request().url().startsWith(origin+prefix))return r.continue();requests.push(r.request().url());return r.abort();});
    await page.goto(origin+prefix);
    await page.getByText("Compiled locally with the original Zephyr optimizer.").waitFor();
    assert.equal(JSON.parse(await page.locator("#planOutput").textContent()).source,"trades");
    await page.getByLabel("Edit the query").fill("SELECT device, SUM(value) AS total FROM sensors WHERE value > 42 GROUP BY device, WINDOW(TUMBLING, SIZE 2 SECONDS) EMIT FINAL;");
    await page.getByRole("button",{name:"Compile plan"}).click();
    const plan=JSON.parse(await page.locator("#planOutput").textContent());
    assert.equal(plan.source,"sensors");assert.equal(plan.window.sizeMs,2000);assert.equal(plan.aggregations[0].func,"SUM");
    await page.getByLabel("Edit the query").fill("SELECT FROM");
    await page.getByRole("button",{name:"Compile plan"}).click();
    await page.getByText(/Query rejected: Unexpected expression token/).waitFor();
    assert.equal(await page.locator("#planOutput").textContent(),"");
    await page.getByRole("button",{name:"Next event"}).click();
    assert.equal(await page.locator("#count").textContent(),"1 / 8");
    await page.getByRole("button",{name:"Run all"}).click();
    assert.equal(await page.locator("#watermark").textContent(),"16500 ms");
    assert.equal(await page.locator("#accepted").textContent(),"2 / 6");
    assert.equal(await page.locator("#closedCount").textContent(),"5");
    assert.equal(await page.getByRole("button",{name:"Next event"}).isDisabled(),true);
    await page.getByLabel("Window size").selectOption("2000");
    await page.getByLabel("Allowed lateness").selectOption("0");
    await page.getByLabel("Window type").selectOption("1000");
    await page.getByRole("button",{name:"Run all"}).click();
    assert.equal(await page.locator("#closedCount").textContent(),"10");
    await page.getByRole("button",{name:"Reset",exact:true}).click();
    assert.equal(await page.locator("#count").textContent(),"0 / 8");
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
    await page.close();
  }
  console.log((production?"Production":"Candidate")+" Zephyr browser: actual parser/optimizer, rejection, watermark/tumbling/sliding/reset, desktop/mobile, no external requests.");
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
