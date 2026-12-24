export const sources=["home","threads","share","unknown"] as const;
export const steps=["exposure","visit","open","login","ready","finish","poster","share","returned","referred",
  "p1","p2","p3","p4","p5","p6","p7","p8","p9"] as const;
type Source=typeof sources[number];
export type Step=typeof steps[number];
export function source(value:string|null):Source{
  return sources.find(s=>s===value)||"unknown";
}
export function consent(){
  try{return localStorage.getItem("flora:bloom:optin")==="yes"&&navigator.doNotTrack!=="1"}catch{return false}
}
export function track(step:Step,channel:Source){
  if(!consent())return;
  try{
    const key="flora:bloom:visit",now=Date.now();
    const old=JSON.parse(sessionStorage.getItem(key)||"null");
    const visitor=localStorage.getItem("flora:bloom:anon")||crypto.randomUUID();
    localStorage.setItem("flora:bloom:anon",visitor);
    const first=localStorage.getItem("flora:bloom:first")||channel;
    localStorage.setItem("flora:bloom:first",first);
    const visit=old&&now-old.at<1800000&&old.channel===channel?old:{session:crypto.randomUUID(),channel,events:[]};
    if(visit.events.includes(step))return;
    visit.events.push(step);visit.at=now;sessionStorage.setItem(key,JSON.stringify(visit));
    if(step.startsWith("p")&&step!=="poster")return;
    const body=JSON.stringify({visitor,first,channel,session:visit.session,events:visit.events});
    void fetch("/api/bloom/events",{method:"POST",headers:{"content-type":"application/json"},body,keepalive:true,credentials:"omit"}).catch(()=>{});
  }catch{/* Reporting is optional. */}
}
