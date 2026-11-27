// Guidance read from earnings-call transcripts: the company's own words, for figures that headlines garble. Oracle gives a
// two-part number (net cash capex, plus customer prepayments that reported capex also includes), so its headlines split
// between "$70B" and "$95B". An entry here counts as confirmed and quoted; headlines that agree join it, and a newer confirmed
// figure from headlines still replaces it. measures: other figures the company gave for the same year under another measure,
// so headlines carrying them are labelled with the measure instead of being taken for competing guidance.
// Add an entry when a transcript gives a figure (said: a short quote; at: when the call ended).
export type CallGuidance={ticker:string;fy:number;low:number;high:number;bound:"about"|"over"|"under"|null;at:string;source:string;said:string;
  speaker:string|null;measures?:{low:number;high:number;name:string}[]};
export const CALL_GUIDANCE:CallGuidance[]=[
  {ticker:"ORCL",fy:2027,low:90,high:95,bound:null,at:"2026-06-10T22:30:00Z",source:"Oracle Q4 FY26 call, Jun 10, 2026",speaker:"CFO Hilary Maxson",
    said:"Net cash outlay for capex of around $70 billion; reported capex higher by $20–25 billion",
    measures:[{low:70,high:70,name:"net cash capex (after customer prepayments)"}]},
  {ticker:"ORCL",fy:2027,low:90,high:95,bound:null,at:"2026-09-10T22:30:00Z",source:"Oracle Q1 FY27 call, Sep 10, 2026",speaker:"CFO Hilary Maxson",
    said:"anticipate $90 billion to $95 billion in CapEx for the full year",
    measures:[{low:70,high:70,name:"net cash capex (after customer prepayments)"}]},
];
