import assert from "node:assert/strict";

export function raceChannel(sql,runWebhook,player) {
  let seq=4500;
  const state=()=>sql(`SELECT jsonb_agg(to_jsonb(j) ORDER BY id) FROM public.assistant_journeys j;
    SELECT jsonb_agg(to_jsonb(i) ORDER BY id) FROM public.assistant_inventory i;
    SELECT jsonb_agg(to_jsonb(c) ORDER BY order_id) FROM public.assistant_service_cancellations c;`);
  function read(peer,id){
    const before=state();
    const reply=runWebhook("--race",String(peer),String(++seq),id);
    assert.equal(reply.status,0,"journey read "+seq);
    assert.ok(state()===before,"private lookup changed a booking");
    return JSON.parse(reply.stdout);
  }
  function check(peer,receipt,roomState,rideState,amount){
    const text=read(peer,receipt.id);
    const room=receipt.orders.find(o=>o.kind==="room").id;
    const ride=receipt.orders.find(o=>o.kind==="ride").id;
    assert.ok(text.includes("Twin · "+roomState+"\n"+room+"\n"),"room receipt "+seq);
    assert.ok(text.includes("Airport · "+rideState+"\n"+ride+"\n"),"ride receipt "+seq);
    assert.ok(text.includes("Giá trị đặt chỗ, chưa xác minh thanh toán · "+amount+" VND"),"booking amount "+seq);
    assert.equal(text.includes("🏨 1,001 VND"),amount==="1,081");
    assert.equal(text.includes("🚐 80 VND"),amount!=="0");
    assert.equal(text.split("/journey "+receipt.id).length,2);
    assert.equal(text.includes("/cancelservice "+room),roomState==="Đã đặt");
    assert.equal(text.includes("/arrival "+ride),rideState==="Đã đặt");
    assert.equal(text.includes("/cancelservice "+ride),rideState==="Đã đặt");
    return text;
  }
  return {
    async withdrawn(receipt,n) {
      const ticket=receipt.orders.find(o=>o.kind==="ride");
      const call=async name=>{
        const r=await fetch("http://127.0.0.1:56484/rpc/assistant_"+name,{
          method:"POST",redirect:"error",headers:{"Content-Type":"application/json",Authorization:"Bearer "+player},
          body:JSON.stringify({p_club:"92000000-0000-4000-8000-000000000001",p_slot:ticket.slots[0].id})
        });
        assert.equal(r.status,200,name);
        return r.json();
      };
      assert.ok(!(await call("arrival_list")).some(x=>x.ride===ticket.id));
      const manifest=await call("ride_manifest");
      assert.deepEqual(manifest.orders.filter(x=>x.ride===ticket.id),[{ride:ticket.id,pending:false,arrival:null}]);
      if(n===203) console.log("PASS T265 dispatch rpc withdrawn ETA absent in both lock orders");
    },
    sold(winner,loser){
      check(81,winner,"Đã đặt","Đã đặt","1,081");
      const sold="Hết chỗ. Dùng /book để chọn lại riêng dịch vụ này.";
      const response=check(82,loser,sold,sold,"0");
      assert.ok(response.endsWith("/triphelp "+loser.id));
      assert.ok(!response.includes("Đã đặt"));
      console.log("PASS T270 journey race webhook one winner and two sold out items");
    },
    decisions(cancelled,bundle,confirmed){
      assert.equal(read(81,cancelled),"Đã hủy báo giá. Chưa đặt chỗ.");
      assert.equal(read(81,bundle),"/bundle "+bundle);
      check(82,confirmed,"Đã đặt","Đã đặt","1,081");
      console.log("PASS T269 journey race webhook cancelled confirmed and bundle only");
    },
    cancellations(released,denied){
      check(82,denied,"CLB từ chối hủy · vẫn giữ chỗ","Đã đặt","1,081");
      console.log("PASS T266 journey race webhook declined room and ride retained");
      check(81,released,"Đã hủy","Đã đặt","80");
      console.log("PASS T267 journey race webhook cancelled room and active ride");
    },
    unlinked(peer,id){
      assert.equal(read(peer,id),"Kiểm tra liên kết và mã hành trình.");
      if(peer===82) console.log("PASS T268 journey race webhook both revoked peers withheld");
    },
  };
}
