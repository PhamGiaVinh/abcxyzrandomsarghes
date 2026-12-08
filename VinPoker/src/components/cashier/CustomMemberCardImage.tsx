/** Existing CR80 uploaded design, shared by cashier and reception. */
export default function CustomMemberCardImage({url,label}:{url:string;label:string}){
 return <div className="overflow-hidden shadow-xl" style={{width:'85.6mm',height:'54mm',borderRadius:'3mm',background:'#fff'}}>
  <img src={url} alt={label} style={{width:'100%',height:'100%',objectFit:'cover',display:'block'}}/>
 </div>;
}
