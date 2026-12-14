"use client";

import { useEffect, useState } from "react";

function date(days:number) {
  return new Date(Date.now()+19800000-days*86400000).toISOString().slice(0,10);
}
type Report={summary:Record<string,string|number>|null;groups:Record<string,(string|number)[][]>};
export default function Funnel() {
  const [range,setRange]=useState("7");
  const [from,setFrom]=useState(()=>date(6));
  const [to,setTo]=useState(()=>date(0));
  const [report,setReport]=useState<Report|null>();
  const [group,setGroup]=useState("Product");
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/admin/analytics/funnel?from="+from+"&to="+to,{signal:controller.signal})
      .then(r=>r.ok?r.json():null).then(data=>{if(!controller.signal.aborted)setReport(data);})
      .catch(()=>{if(!controller.signal.aborted)setReport(null);});
    return ()=>controller.abort();
  },[from,to]);
  return <section className="bg-white rounded-xl border border-slate-200 p-5 my-5 text-sm">
    <div className="flex gap-3 items-center flex-wrap">
      <h2 className="text-lg font-semibold mr-auto">Conversion funnel</h2>
      <select aria-label="Funnel dates" value={range} onChange={e=>{
        const v=e.target.value;
        setRange(v);
        if(v==="custom") return;
        setFrom(date(v==="y"?1:Number(v)-1));
        setTo(date(v==="y"?1:0));
      }}>
        <option value="1">Today</option><option value="y">Yesterday</option>
        <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="custom">Custom</option>
      </select>
      {range==="custom" && <><input aria-label="From" type="date" value={from} onChange={e=>setFrom(e.target.value)}/>
        <input aria-label="To" type="date" value={to} onChange={e=>setTo(e.target.value)}/></>}
    </div>
    <p className="my-3 text-slate-500">{from} – {to} IST · Opted-in browsers only. History before tracking began is unavailable.
    Conversion counts buyers per observed visitor. Completion matches starts and orders within the selected dates. Unmatched starts count as abandoned after 24 hours. Attempts include COD submissions. Failures reflect browser-reported payment errors.</p>
    {report===undefined?"Loading…":!report?"Report unavailable. Check dates and retry.":!report.summary?"No tracked events in this period.":<>
      <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5">
        {Object.entries(report.summary).map(([label,value])=><div key={label} className="bg-slate-50 p-3 rounded-lg">
          <dt>{label}</dt><dd className="font-semibold text-xl">{value}</dd></div>)}
      </dl>
      <select aria-label="Break down by" value={group} onChange={e=>setGroup(e.target.value)}>
        {Object.keys(report.groups).map(k=><option key={k}>{k}</option>)}
      </select>
      <div className="overflow-auto max-h-80"><table className="w-full text-left">
        <thead><tr>{[group,"Visitors","Views","Orders","Conversion"].map(k=><th className="p-2" key={k}>{k}</th>)}</tr></thead>
        <tbody>{report.groups[group].map(row=><tr className="border-t border-slate-100" key={row[0]}>
          {row.map((cell,i)=><td className="p-2" key={i}>{cell}</td>)}</tr>)}</tbody>
      </table></div>
      <p className="text-slate-500">State is known only for checkouts with submitted shipping details. Product rows count visitors with an event containing that ID.</p>
    </>}
  </section>;
}
