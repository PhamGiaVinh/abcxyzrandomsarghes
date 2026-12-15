import {useEffect,useRef,useState} from "react";

// Local analyser only. Audio is never routed to the speakers, recorder or provider.
export function DeviceMeter(){
 const [message,set]=useState("Nói thử để kiểm tra tín hiệu. Âm thanh chỉ được đo trên máy.")
 const [busy,toggle]=useState(false)
 const bar=useRef<HTMLMeterElement>(null)
 const dispose=useRef<()=>void>(()=>{})
 useEffect(()=>{
   const hide=()=>{if(document.hidden)dispose.current()}
   document.addEventListener("visibilitychange",hide)
   return ()=>{document.removeEventListener("visibilitychange",hide);dispose.current()}
 },[])
 async function start(){
   if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext){set("Cần trình duyệt hỗ trợ mic và kết nối HTTPS.");return}
   let ctx:AudioContext|undefined,stream:MediaStream|undefined,frame=0,closed=false,heard=false
   function stop(){
     if(closed)return
     closed=true
     clearTimeout(timer)
     cancelAnimationFrame(frame)
     stream?.getTracks().forEach(t=>t.stop())
     void ctx?.close().catch(()=>{})
     if(bar.current)bar.current.value=0
     toggle(false)
     set(heard?"Đã nhận tín hiệu. Mic đã tắt.":"Chưa nhận tín hiệu. Kiểm tra thiết bị đầu vào và quyền mic.")
   }
   const timer=setTimeout(stop,30000)
   dispose.current=stop
   toggle(true)
   set("Chờ cấp quyền micro…")
   try{
     ctx=new AudioContext()
     const audio=ctx
     const pending=navigator.mediaDevices.getUserMedia({audio:true})
     void audio.resume().catch(()=>{})
     stream=await pending
     if(closed){stream.getTracks().forEach(t=>t.stop());return}
     const analyser=audio.createAnalyser()
     audio.createMediaStreamSource(stream).connect(analyser)
     const samples=new Float32Array(analyser.fftSize)
     stream.getAudioTracks()[0].onended=stop
     set("Đang đo tối đa 30 giây · Không ghi lệnh")
     function draw(){
       if(closed)return
       analyser.getFloatTimeDomainData(samples)
       let energy=0
       for(const s of samples)energy+=s*s
       const rms=Math.sqrt(energy/samples.length)
       if(rms>.008&&!heard){heard=true;set("Đã nhận tín hiệu · Chỉ đo âm lượng")}
       if(bar.current)bar.current.value=Math.min(1,rms*9)
       frame=requestAnimationFrame(draw)
     }
     draw()
   }catch(error){
     if(closed)return
     stop()
     set(error instanceof DOMException&&error.name==="NotAllowedError"?"Hãy cho phép micro trong cài đặt trang, rồi thử lại.":"Không mở được mic. Kiểm tra kết nối và ứng dụng khác đang dùng mic.")
   }
 }
 return <div className="variance-meter">
   <button type="button" onClick={()=>busy?dispose.current():void start()}>{busy?"Dừng thử":"Thử mic"}</button>
   <div><meter className="w-full" ref={bar} min={0} max={1} aria-label="Mức tín hiệu mic"/><p role="status">{message}</p></div>
 </div>
}
