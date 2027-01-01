import assert from "node:assert/strict";

// Keep the original PG records separate. A shared browser run is not a UAT sign-off.
export function traceOwnerAndCrm(files,days) {
  const refs=new Map();
  function suite(path,revision) {
    const lines=files.get(path).split(/\r?\n/);
    return (numbers,marker,layer,photo="")=>{
      const line=lines.indexOf("PASS "+marker);
      assert(line>=0 && line===lines.lastIndexOf("PASS "+marker),marker);
      if(photo) assert(files.has(photo),photo);
      for(const n of numbers) {
        const id="T"+n;
        assert(!refs.has(id) && n>=391 && n<=460,id);
        refs.set(id,{path,revision,line:"L"+(line+1),layer,photo});
      }
    };
  }
  const windows=suite("continue-1230/windows-web-20270101150837.log","25b1082b4");
  for(const [i,[zone,,,hours]] of days.entries()){
    const n=391+i*8;
    for(const [j,phase] of ["original","following","reread"].entries()){
      const width=[390,820,1440][(i+j)%3];
      const ids=j?[n+5+j]:Array.from({length:6},(_,k)=>n+k);
      const range=j?"T"+ids[0]:"T"+n+"-T"+(n+5);
      windows(ids,[range,zone,hours,phase,width].join(" "),
        "Chromium "+width+" · Auth và RPC mô phỏng từ bản PG17 đã lưu",
        "continue-1230/vp-owner-route-Sqkz1S/T"+ids.at(-1)+"-"+width+".png");
    }
  }
  const crm=suite("continue-1230/crm-all-20270101152427.log","72de4dbb0");
  const api="PostgREST TEST và PostgreSQL 17 · danh tính giả";
  const ui="TelegramLink trên Chromium · "+api;
  crm([431],"T431 support independent, both views default off",ui);
  crm([432],"T432 consent at revision one",ui);
  crm([433],"T433 lost withdrawal response reconciled without repeat",ui);
  crm([434],"T434 stale browser decision rejected",ui+" · PT409 (HTTP 409)","continue-1230/crm-all-stale-820.png");
  crm([435],"T435 only new revision eligible",ui);
  crm([436,444],"T436 T444 unlink stopped eligibility and followup lookup",ui);
  crm([437,438,439],"T437-T439 wrong customer, club and predecessor never linked",api);
  crm([440],"T440 no automatic followup",ui);
  crm([441,442,443],"T441-T443 same confirmation in two tabs, no profile sharing, closure retained",ui,"continue-1230/crm-all-linked-1440.png");
  crm([445],"T445 exact 06:00 followup attributed once to new owner day",api);
  crm([446,447,448],"T446-T448 support deadlines across weekend at opening, closing and final second",api);
  crm([449],"T449 disabled rule leaves no deadline and does not change prior assignments",api);
  crm([450],"T450 routing and replay retain responder, one route, five-minute cashier SLA",api);
  const active="T451-T453 active, queued and sending blocked without erasure";
  crm([451],active,api);
  crm([452,453],active,ui);
  crm([454,455,456],"T454-T456 wrong customer, club and link keep both transcripts",api);
  crm([457,458,459,460],"T457-T460 cancellation, duplicate confirmation, other content, audit and receipt retained",ui,"continue-1230/crm-all-erased-390.png");
  assert.equal(refs.size,70);
  return refs;
}
