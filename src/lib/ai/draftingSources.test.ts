import test from "node:test";
import assert from "node:assert/strict";
import { fakeDb } from "../payments/fakeDb.test-helper.ts";
import { callbackWith } from "./runCore.ts";
import { documentQuestion, unsupportedCitation } from "./draftingSources.ts";
import { AI_TOOLS } from "./tools.ts";

test("drafting tools search by topic, not by the parties' identity", () => {
  for (const tool of ["contract-drafter", "simple-contract", "contract-review", "contract-negotiator", "contracts-pro", "legal-opinion-letter"]) {
    assert.equal(AI_TOOLS[tool].retrieval?.optional, true);
    assert.equal(AI_TOOLS[tool].citationsOptional?.({}), true);
  }
  const topic = documentQuestion("contract-drafter", {type:"rent", fields:[
    {label:"هوية المؤجر", value:"secret"}, {label:"موضوع العقد", value:"إيجار متجر"},
  ]}, "");
  assert.match(topic, /إيجار متجر/);
  assert.doesNotMatch(topic, /secret/);
  assert.equal(documentQuestion("legal-opinion-letter", { subject:"طلب", legal_ref:"نظام العمل", sender_name:"secret" }, ""), "طلب\nنظام العمل");
});

test("a valid source cannot disguise an invented one", () => {
  assert.ok(unsupportedCitation({sections:[{body:"نص [S1] ثم [S99]"}]}, [], {S1:{}}));
  assert.ok(unsupportedCitation({}, ["S1","S2"], {S1:{}}));
  assert.ok(unsupportedCitation({cited:[{law:"نظام العمل",article:"غير معلوم"}]}, [], {}));
  assert.equal(unsupportedCitation({body:"البند الأول"}, [], {}), null);
  // Release 29: the prompt's own empty example row is not a citation.
  assert.equal(unsupportedCitation({cited:[{law:"",article:0,as_written:""}]}, [], {}), null);
});

for (const mode of ["ok", "similarName", "missing", "unavailable", "unknownMarker", "plain"]) test("contract callback: " + mode, async () => {
  const id="11111111-2222-4333-8444-555555555555";
  const saved: Record<string,unknown>[] = [];
  let refunds=0;
  const {client}=fakeDb(q=>{
    if(q.table==="ai_runs" && q.op==="select") return {data:{id,user_id:"u",tool:"contract-drafter",class:"job",status:"running",input:{},source_ids:{}}};
    if(q.table==="ai_runs" && q.op==="update") { saved.push(q.payload as Record<string,unknown>); return {data:[{id}]}; }
    if(q.table==="ai_fail_run") refunds++;
    return {};
  });
  const admin=Object.assign(client,{schema:()=>({from:(table:string)=>table==="laws"
    ? {select:()=>({ilike:()=>({limit:async()=>mode==="unavailable"?{error:{code:"timeout"}}:{data:[{slug:"other",title:"نظام العمل التطوعي",status:"active"},{slug:"labor",title:"نظام العمل",status:"active"}]}})})}
    : {select:()=>({in:()=>({in:async()=>({data:[{id:"a",number:80,law_slug:mode==="similarName"?"other":"labor",status:"active"}]})})})}
  })});
  const body=mode==="plain"?"المادة الأولى من هذا العقد":mode==="unknownMarker"?"شرط [S99]":"وفق المادة "+(mode==="missing"?999:80)+" من نظام العمل.";
  const result=await callbackWith(admin as never,{run_id:id,status:"succeeded",output:{
    title:"عقد",sections:[{heading:"الأول",body},{heading:"الثاني",body:"التوقيع"}],cited:[],
  },citations:[]});
  const valid=mode==="ok"||mode==="plain";
  assert.equal(result.body.final,valid?"succeeded":"failed");
  assert.equal(refunds,valid?0:1);
  assert.equal(saved.length,valid?1:0);
  if(mode==="ok") assert.match(JSON.stringify(saved), /labor#a/);
});
