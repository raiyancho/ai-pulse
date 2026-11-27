"""Self-contained HTML dashboard (one file, inline CSS/JS, no network needed to view).

Tabs: Daily | Weekly | Data quality | Sources. Frozen panes: the indicator column and the
date header stay in place while you scroll, and each table opens scrolled to the newest
date. Hovering highlights the row and date. Cells use exactly the same values, colors and
stale/carried/N/A markers as the PNG. Hovering a cell shows its true observation
date, status, source and method; the search box filters rows; section headers
collapse. All text from configs and APIs is HTML-escaped.
"""

from __future__ import annotations

import html
import math
from datetime import datetime
from pathlib import Path

import pandas as pd

from ..formatting import fmt_value
from ..grid import NA, STALE, UNAVAILABLE, Grid

E = html.escape

def _attr(v) -> str:
    return E("" if v is None else str(v), quote=True)


def _grid_table(grid: Grid, meta: dict[str, dict]) -> str:
    cols = grid.columns
    head = ['<thead><tr><th class="lbl">Indicator</th><th class="tag" title="P = proxy, U = unavailable"></th>']
    ordered = sorted(cols)
    month_start = {d for i, d in enumerate(ordered) if i == 0 or d.month != ordered[i - 1].month}
    newest_d = max(cols) if cols else None
    for d in cols:
        top = d.strftime("%b") if d in month_start else (d.strftime("%a") if grid.kind == "daily" else "Wk")
        cls = "d" + (" newest" if d == newest_d else "") + (" ms" if d in month_start else "")
        head.append(f'<th class="{cls}" data-date="{d.isoformat()}"><span class="dow">{top}</span>{d.month}/{d.day}</th>')
    head.append("</tr></thead>")
    body = []
    for sec, rows in grid.sections():
        sid = "".join(ch for ch in sec.lower() if ch.isalnum())
        body.append(f'<tbody class="sec" data-sec="{sid}"><tr class="sech"><th colspan="{len(cols) + 2}">'
                    f'<button type="button" class="tog" aria-expanded="true">{E(sec)}</button></th></tr></tbody>')
        body.append(f'<tbody class="rows" data-sec="{sid}">')
        for r in rows:
            ind = r.ind
            m = meta.get(ind.id, {})
            label = ind.label + (f"  [{r.note}]" if r.note and r.note != "unavailable" else "")
            tag = {"PROXY": "P", "UNAVAILABLE": "U"}.get(ind.classification, "")
            cls = "unav" if ind.is_unavailable else ""
            body.append(
                f'<tr class="{cls}" data-label="{_attr(label.lower())}" data-name="{_attr(label)}" '
                f'data-unit="{_attr(ind.unit)}" data-class="{_attr(ind.classification)}" '
                f'data-src="{_attr(m.get("provider", ""))}" data-sid="{_attr(m.get("source_series", ""))}" '
                f'data-method="{_attr(ind.unavailable_reason if ind.is_unavailable else ind.method)}">'
                f'<th class="lbl" scope="row">{E(label)}</th><td class="tag">{tag}</td>')
            for d, c in zip(cols, r.cells):
                if c.status in (NA, UNAVAILABLE) or c.value is None:
                    txt = "n/a" if c.status == UNAVAILABLE else "N/A"
                    obs = f' data-d="{c.obs_date.isoformat()}"' if c.obs_date else ""
                    ms = " ms" if d in month_start else ""
                    body.append(f'<td class="na{ms}" data-c="{d.isoformat()}" data-s="{c.status}"{obs}>{txt}</td>')
                    continue
                txt = fmt_value(c.value, ind.fmt)
                classes = []
                if c.status == STALE:
                    classes.append("stale")
                    txt += "†"
                if c.carried:
                    classes.append("carried")
                style = f' style="background:{c.color}"' if c.color else ""
                if d in month_start:
                    classes.append("ms")
                body.append(f'<td class="{" ".join(classes)}"{style} data-c="{d.isoformat()}" data-s="{c.status}" '
                            f'data-d="{c.obs_date.isoformat()}">{E(txt)}</td>')
            body.append("</tr>")
        body.append("</tbody>")
    return (f'<div class="scroller"><table class="hm">{"".join(head)}{"".join(body)}</table>'
            f'<div class="padr" aria-hidden="true"></div></div>')


def _fmt_cell(v) -> str:
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return ""
    if isinstance(v, float):
        return f"{v:,.4g}" if abs(v) < 1e5 else f"{v:,.0f}"
    return str(v)


def _quality_table(q: pd.DataFrame) -> str:
    cols = [("section", "Section"), ("label", "Indicator"), ("classification", "Class"), ("status", "Status"),
            ("flags", "Flags"), ("latest_value", "Latest"), ("unit", "Unit"), ("observation_date", "Obs date"),
            ("staleness_days", "Age (d)"), ("provider", "Source"), ("failure_reason", "Failure / reason")]
    head = "".join(f'<th data-k="{i}">{E(t)}</th>' for i, (_, t) in enumerate(cols))
    rows = []
    for rec in q.to_dict("records"):
        tds = []
        for k, _ in cols:
            v = rec.get(k)
            if k == "status":
                tds.append(f'<td><span class="pill s-{_attr(str(v).lower())}">{E(str(v))}</span></td>')
            elif k == "staleness_days" and v is not None and not (isinstance(v, float) and math.isnan(v)):
                tds.append(f'<td class="num">{int(v)}</td>')
            elif k == "latest_value":
                tds.append(f'<td class="num">{E(_fmt_cell(v))}</td>')
            else:
                tds.append(f"<td>{E(_fmt_cell(v))}</td>")
        rows.append("<tr>" + "".join(tds) + "</tr>")
    return f'<table class="qt" id="qt"><thead><tr>{head}</tr></thead><tbody>{"".join(rows)}</tbody></table>'


def _simple_table(df: pd.DataFrame, cols: list[tuple[str, str]], wide: set[str] = frozenset(),
                  mid: set[str] = frozenset()) -> str:
    """Escaped, sortable table of selected DataFrame columns."""
    head = "".join(f"<th>{E(t)}</th>" for _, t in cols)
    rows = []
    for rec in df.to_dict("records"):
        tds = []
        for k, _ in cols:
            v = rec.get(k)
            cls = ' class="num"' if isinstance(v, (int, float)) and not isinstance(v, bool) else (
                ' class="wide"' if k in wide else (' class="mid"' if k in mid else ""))
            if k == "status" and v:
                tds.append(f'<td><span class="pill s-{_attr(str(v).lower())}">{E(str(v))}</span></td>')
            else:
                tds.append(f"<td{cls}>{E(_fmt_cell(v))}</td>")
        rows.append("<tr>" + "".join(tds) + "</tr>")
    return f'<table class="qt"><thead><tr>{head}</tr></thead><tbody>{"".join(rows)}</tbody></table>'


CSS = """
:root{--navy:#1F3864;--sec:#D6DCE4;--na:#F2F2F2;--na-fg:#9A9A9A;--line:#E3E3E3;--muted:#555;--text:#111;--bg:#fff;
color-scheme:light}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--text);font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",
Arial,"Liberation Sans",sans-serif}
header{padding:18px 16px 10px;max-width:100%}
h1{margin:0;font-size:22px;color:var(--navy);letter-spacing:-.01em}
.sub{color:var(--muted);margin-top:4px}
.fixture{background:#FFC7CE;color:#9C0006;font-weight:700;padding:6px 16px}
.bar{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;padding:8px 16px;border-bottom:1px solid var(--line);
position:sticky;top:0;background:var(--bg);z-index:5}
.tabs{display:flex;gap:4px}
.tabs button{border:1px solid var(--navy);background:#fff;color:var(--navy);padding:5px 12px;border-radius:4px;
font:inherit;font-weight:600;cursor:pointer}
.tabs button[aria-selected=true]{background:var(--navy);color:#fff}
.bar input[type=search]{font:inherit;padding:5px 8px;border:1px solid #bbb;border-radius:4px;min-width:200px}
.bar label{color:var(--muted);display:flex;gap:6px;align-items:center;cursor:pointer}
.counts{margin-left:auto;color:var(--muted)}
.panel{display:none;padding:10px 16px 24px}
.panel.on{display:block}
.wrap{overflow:auto;border:1px solid var(--line)}
.scroller{display:flex;width:max-content;align-items:stretch}
.padr{flex:none;width:var(--padw,0px)}
/* date columns snap into place right beside the frozen indicator column */
.wrap.fit{scroll-snap-type:x proximity;scroll-padding-left:calc(var(--lblw) + 22px)}
table.hm thead th.d{scroll-snap-align:start}
.wrap.fit{overscroll-behavior:contain}
.panel{padding-bottom:8px}
table.hm{border-collapse:separate;border-spacing:0;font-variant-numeric:tabular-nums}
table.hm thead th{position:sticky;top:0;z-index:3;background:var(--navy);color:#fff;font-weight:700;
padding:5px 4px;text-align:center;white-space:nowrap;border-right:1px solid #fff}
table.hm thead th.lbl{left:0;z-index:4;text-align:left;padding-left:10px;background:var(--navy);color:#fff;
font-weight:700}
table.hm thead th.tag{position:sticky;left:var(--lblw);z-index:4;background:var(--navy);width:22px;min-width:22px;max-width:22px;padding:0}
.dow{display:block;font-size:10px;font-weight:400;color:#C9D3E6}
table.hm th.lbl{position:sticky;left:0;z-index:2;background:#fff;text-align:left;font-weight:400;white-space:nowrap;
padding:3px 10px;border-bottom:1px solid var(--line);min-width:var(--lblw);max-width:var(--lblw);overflow:hidden;
text-overflow:ellipsis}
table.hm td.tag{position:sticky;left:var(--lblw);z-index:2;background:#fff;color:#7F7F7F;font-weight:700;font-size:10px;
text-align:center;width:22px;min-width:22px;max-width:22px;padding:0;border-bottom:1px solid var(--line)}
table.hm td{min-width:60px;height:24px;padding:0 5px;text-align:center;white-space:nowrap;border-right:1px solid #fff;
border-bottom:1px solid #fff;position:relative;font-size:12px}
table.hm td.na{background:var(--na);color:var(--na-fg);font-size:11px}
table.hm td.stale{font-style:italic;color:#444}
table.hm td.carried::before{content:"";position:absolute;left:1px;top:1px;border-style:solid;border-width:7px 7px 0 0;
border-color:#3F3F3F transparent transparent transparent}
tr.sech th{position:sticky;left:0;background:var(--sec);text-align:left;padding:0}
.tog{all:unset;display:inline-block;position:sticky;left:0;cursor:pointer;color:var(--navy);font-weight:700;
text-transform:uppercase;font-size:12px;padding:6px 10px;letter-spacing:.02em}
.tog::before{content:"\\25BE  "}
.tog[aria-expanded=false]::before{content:"\\25B8  "}
.tog:focus-visible{outline:2px solid var(--navy);outline-offset:-2px}
tbody.collapsed{display:none}
tr.unav{display:none}
body.show-unav tr.unav{display:table-row}
tr.hidden,tbody.hidden{display:none}
table.hm tbody.rows tr.hov th.lbl,table.hm tbody.rows tr.hov td.tag{background:#E3EAF6}
table.hm tbody.rows tr.hov th.lbl{font-weight:600}
table.hm thead th.hl{background:#3A5BA0}
table.hm td.hlcell{outline:2px solid var(--navy);outline-offset:-2px}
table.hm thead th.newest{box-shadow:inset 0 -3px 0 #F4B183}
table.hm td.ms,table.hm thead th.ms{border-left:2px solid #8A9BBE}
table.hm thead th.ms .dow{color:#fff;font-weight:700}
.jump{display:flex;gap:4px;align-items:center;color:var(--muted)}
.jump button{border:1px solid #bbb;background:#fff;color:var(--text);padding:3px 8px;border-radius:4px;font:inherit;font-size:12px;cursor:pointer}
.jump button:hover{border-color:var(--navy)}
.xl{border:1px solid #107C41;color:#107C41;background:#fff;padding:3px 10px;border-radius:4px;font-weight:600;font-size:12px;text-decoration:none;white-space:nowrap}
.xl:hover{background:#107C41;color:#fff}
#tip{position:fixed;z-index:10;pointer-events:none;background:#1b1b1b;color:#fff;padding:8px 10px;border-radius:6px;
font-size:12px;max-width:380px;box-shadow:0 4px 16px rgba(0,0,0,.25);display:none;line-height:1.45}
#tip b{color:#fff}#tip .m{color:#cfd6e2}
.notes{color:var(--muted);font-size:12px;max-width:1100px}
.notes li{margin:3px 0}
.legend{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;color:var(--muted);font-size:12px;margin:10px 0}
.sw{display:inline-block;width:46px;height:12px;vertical-align:middle;border:1px solid #ddd}
table.qt{border-collapse:collapse;font-size:12px;width:100%;min-width:1100px}
table.qt th{position:sticky;top:0;background:var(--navy);color:#fff;text-align:left;padding:6px;cursor:pointer;
white-space:nowrap}
table.qt th[aria-sort]::after{content:" \\2195";opacity:.6}
table.qt td{border-bottom:1px solid var(--line);padding:4px 6px;vertical-align:top}
table.qt td:nth-child(2){min-width:190px}table.qt td:nth-child(8){white-space:nowrap}
table.qt td:nth-child(10){min-width:170px}table.qt td:nth-child(11){min-width:320px}
table.qt td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
table.qt td.wide{min-width:380px;max-width:620px;white-space:normal}
table.qt td.mid{min-width:240px;max-width:360px}
h2{font-size:15px;color:var(--navy);margin:18px 0 6px}
.s-active,.s-open{background:#C6EFCE;color:#006100}.s-closed,.s-settled,.s-finalized,.s-determined{background:#D9D9D9;color:#444}
.pill{display:inline-block;padding:1px 7px;border-radius:9px;font-weight:700;font-size:11px;background:#D9D9D9}
.s-ok{background:#C6EFCE;color:#006100}.s-stale{background:#FFEB9C;color:#7F6000}
.s-failed,.s-no_data{background:#FFC7CE;color:#9C0006}.s-unavailable{background:#D9D9D9;color:#444}
@media (max-width:700px){:root{--lblw:170px!important}.counts{margin-left:0;width:100%}}
"""

JS = r"""
(function(){
  var tabs=document.querySelectorAll('.tabs button'), panels=document.querySelectorAll('.panel');
  var latestRight = document.body.dataset.latest === 'right';
  function toNewest(panel){
    panel.querySelectorAll('.wrap').forEach(function(w){
      if(w.dataset.scrolled) return;
      var t = w.querySelector('table.hm');
      // open with the newest date at the right edge of the view (as many days as fit)
      if(latestRight && t) w.scrollLeft = Math.max(0, t.offsetWidth - w.clientWidth);
      w.dataset.scrolled = '1';
    });
  }
  function fit(){
    document.querySelectorAll('.panel.on .wrap.fit').forEach(function(w){
      w.style.height = Math.max(240, window.innerHeight - w.getBoundingClientRect().top - 10) + 'px';
      var t = w.querySelector('table.hm');
      if(!t) return;
      // trailing space: lets the last date column scroll all the way up to the frozen labels
      var head = t.tHead.rows[0].cells, frozen = head[0].offsetWidth + head[1].offsetWidth;
      var lastCol = head[head.length - 1].offsetWidth;
      w.style.setProperty('--padw', Math.max(0, w.clientWidth - frozen - lastCol) + 'px');
      w.style.scrollPaddingLeft = frozen + 'px';  // snap columns exactly to the frozen edge
    });
  }
  window.addEventListener('resize', fit);
  window.addEventListener('load', fit);
  function show(id){
    tabs.forEach(function(b){b.setAttribute('aria-selected', b.dataset.p===id?'true':'false');});
    panels.forEach(function(p){p.classList.toggle('on', p.id===id);});
    var on = document.getElementById(id);
    fit(); toNewest(on);                      // reading layout forces it, so this works immediately
    setTimeout(function(){ fit(); }, 50);     // and once more after fonts/layout settle
    window.scrollTo(0, 0);
    try{localStorage.setItem('mh-tab', id);}catch(e){}
  }
  tabs.forEach(function(b){b.addEventListener('click', function(){show(b.dataset.p);});});
  var saved=null; try{saved=localStorage.getItem('mh-tab');}catch(e){}
  show(saved && document.getElementById(saved) ? saved : 'p-daily');

  document.querySelectorAll('.tog').forEach(function(b){
    b.addEventListener('click', function(){
      var sec=b.closest('tbody').dataset.sec, open=b.getAttribute('aria-expanded')==='true';
      b.closest('table').querySelectorAll('tbody.rows[data-sec="'+sec+'"]').forEach(function(t){t.classList.toggle('collapsed', open);});
      b.setAttribute('aria-expanded', open?'false':'true');
    });
  });

  var q=document.getElementById('q');
  q.addEventListener('input', function(){
    var s=q.value.trim().toLowerCase();
    document.querySelectorAll('table.hm tbody.rows tr').forEach(function(tr){
      tr.classList.toggle('hidden', s!=='' && tr.dataset.label.indexOf(s)<0);
    });
    document.querySelectorAll('table.hm tbody.sec').forEach(function(h){
      var rows=h.parentNode.querySelectorAll('tbody.rows[data-sec="'+h.dataset.sec+'"] tr:not(.hidden):not(.unav)');
      h.classList.toggle('hidden', s!=='' && rows.length===0);
    });
    document.querySelectorAll('#qt tbody tr').forEach(function(tr){
      tr.classList.toggle('hidden', s!=='' && tr.cells[1].textContent.toLowerCase().indexOf(s)<0);
    });
  });
  var u=document.getElementById('unav');
  u.addEventListener('change', function(){document.body.classList.toggle('show-unav', u.checked);});

  var hl=null;
  function clearHl(){ if(!hl) return; hl.td.classList.remove('hlcell'); hl.tr.classList.remove('hov'); if(hl.th) hl.th.classList.remove('hl'); hl=null; }
  document.addEventListener('mouseover', function(e){
    var td=e.target.closest('table.hm td[data-c]');
    if(!td){ var row=e.target.closest('table.hm tbody.rows tr'); clearHl(); if(row){ row.classList.add('hov'); hl={td:row, tr:row, th:null}; } return; }
    if(hl && hl.td===td) return;
    clearHl();
    var table=td.closest('table'), th=table.tHead.rows[0].cells[td.cellIndex];
    td.classList.add('hlcell'); td.parentNode.classList.add('hov'); if(th) th.classList.add('hl');
    hl={td:td, tr:td.parentNode, th:th};
  });
  // jump buttons: line the chosen start date up right next to the frozen indicator column
  document.querySelectorAll('.jump button').forEach(function(b){
    b.addEventListener('click', function(){
      var w = document.querySelector('.panel.on .wrap.fit'), t = w && w.querySelector('table.hm');
      if(!t) return;
      var head = t.tHead.rows[0].cells, frozen = head[0].offsetWidth + head[1].offsetWidth;
      if(b.dataset.j === 'new'){ w.scrollLeft = Math.max(0, t.offsetWidth - w.clientWidth); return; }
      var newest = new Date(head[head.length - 1].dataset.date + 'T00:00:00'), target = new Date(newest);
      if(b.dataset.j === 'ytd'){ target = new Date(newest.getFullYear(), 0, 1); }
      else { target.setMonth(target.getMonth() - parseInt(b.dataset.j, 10)); }
      var iso = target.toISOString().slice(0, 10), col = null;
      for(var i = 2; i < head.length; i++){ if(head[i].dataset.date >= iso){ col = head[i]; break; } }
      if(col) w.scrollLeft = Math.max(0, col.offsetLeft - frozen);
    });
  });
  var tip=document.getElementById('tip'), STATUS={ok:'OK',stale:'Stale (older than freshness threshold)',na:'No observation',unavailable:'Unavailable (no free/compliant source)'};
  function esc(s){var d=document.createElement('div'); d.textContent=s==null?'':String(s); return d.innerHTML;}
  document.addEventListener('mouseover', function(e){
    var td=e.target.closest('table.hm td[data-c]'); if(!td){tip.style.display='none';return;}
    var tr=td.parentNode, s=td.dataset.s, extra='';
    if(td.classList.contains('carried')) extra='<br><span class="m">Not yet published for this date; prior observation shown.</span>';
    tip.innerHTML='<b>'+esc(tr.dataset.name)+'</b><br>'+
      'Column: '+esc(td.dataset.c)+' &middot; Value: <b>'+esc(td.textContent)+'</b> '+esc(tr.dataset.unit)+'<br>'+
      'Observation date: '+esc(td.dataset.d||'-')+' &middot; '+esc(STATUS[s]||s)+extra+'<br>'+
      '<span class="m">'+esc(tr.dataset.class)+' &middot; '+esc(tr.dataset.src)+(tr.dataset.sid?' ('+esc(tr.dataset.sid)+')':'')+'</span><br>'+
      '<span class="m">'+esc(tr.dataset.method)+'</span>';
    tip.style.display='block';
  });
  document.addEventListener('mousemove', function(e){
    if(tip.style.display!=='block') return;
    var x=e.clientX+14, y=e.clientY+14, w=tip.offsetWidth, h=tip.offsetHeight;
    if(x+w>window.innerWidth-8) x=e.clientX-w-14;
    if(y+h>window.innerHeight-8) y=e.clientY-h-14;
    tip.style.left=x+'px'; tip.style.top=y+'px';
  });

  document.querySelectorAll('table.qt').forEach(function(qt){
    qt.querySelectorAll('thead th').forEach(function(th, i){
      th.setAttribute('aria-sort','none');
      th.addEventListener('click', function(){
        var asc=th.getAttribute('aria-sort')!=='ascending';
        qt.querySelectorAll('thead th').forEach(function(o){o.setAttribute('aria-sort','none');});
        th.setAttribute('aria-sort', asc?'ascending':'descending');
        var body=qt.tBodies[0], rows=Array.prototype.slice.call(body.rows);
        rows.sort(function(a,b){
          var x=a.cells[i].textContent.trim(), y=b.cells[i].textContent.trim();
          var nx=parseFloat(x.replace(/,/g,'')), ny=parseFloat(y.replace(/,/g,''));
          var r=(!isNaN(nx)&&!isNaN(ny))?nx-ny:x.localeCompare(y);
          return asc?r:-r;
        });
        rows.forEach(function(r){body.appendChild(r);});
      });
    });
  });
})();
"""


def write_dashboard(path: Path, daily: Grid, weekly: Grid, quality: pd.DataFrame, *, notes: list[str],
                    generated_at: datetime, palette: dict, color_mode: str, fixture_mode: bool = False,
                    sources: pd.DataFrame | None = None, markets: pd.DataFrame | None = None,
                    latest_on: str = "right", excel_name: str | None = None) -> Path:
    meta = {r["indicator_id"]: r for r in quality.to_dict("records")}
    counts = quality["status"].value_counts().to_dict()
    count_txt = " · ".join(f"{k} {v}" for k, v in sorted(counts.items()))
    asof = max(daily.columns) if daily.columns else None
    wk = max(weekly.columns) if weekly.columns else None
    title = "Market Heat Map" + (" (FIXTURE DATA - NOT LIVE)" if fixture_mode else "")
    label_w = 300
    legend = (
        f'<div class="legend">'
        f'<span><span class="sw" style="background:linear-gradient(90deg,{palette["bad"]},{palette["mid"]},{palette["good"]})">'
        f'</span> unfavorable &rarr; favorable</span>'
        f'<span><span class="sw" style="background:linear-gradient(90deg,{palette["neutral_low"]},{palette["mid"]},'
        f'{palette["neutral_high"]})"></span> neutral rows: low &rarr; high</span>'
        f'<span>&dagger; stale</span><span>&#9698; corner = not yet published, prior value shown</span>'
        f'<span>N/A = no observation</span><span>P = proxy</span><span>Hover a cell for its source and true date; notes in Sources</span></div>')
    notes_html = "<ul class=\"notes\">" + "".join(f"<li>{E(n)}</li>" for n in notes) + "</ul>"
    doc = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{E(title)}</title>
<style>:root{{--lblw:{label_w}px}}{CSS}</style></head>
<body data-latest="{E(latest_on)}">
{'<div class="fixture">FIXTURE DATA - NOT LIVE</div>' if fixture_mode else ''}
<header><h1>{E(title)}</h1>
<div class="sub">As of the {E(asof.strftime('%a %b %-d, %Y') if asof else 'n/a')} close &middot; color mode: {E(color_mode)}
&middot; generated {E(generated_at.strftime('%Y-%m-%d %H:%M %Z'))}</div></header>
<div class="bar" role="toolbar">
  <div class="tabs" role="tablist">
    <button type="button" role="tab" data-p="p-daily">Daily</button>
    <button type="button" role="tab" data-p="p-weekly">Weekly</button>
    <button type="button" role="tab" data-p="p-quality">Data quality</button>
    <button type="button" role="tab" data-p="p-sources">Sources</button>
  </div>
  <input id="q" type="search" placeholder="Filter indicators..." aria-label="Filter indicators">
  <label><input id="unav" type="checkbox"> show unavailable rows</label>
  <div class="jump" role="group" aria-label="Jump to date">Jump: <button type="button" data-j="ytd">YTD</button>
    <button type="button" data-j="6m">6M</button><button type="button" data-j="3m">3M</button>
    <button type="button" data-j="1m">1M</button><button type="button" data-j="new">Newest</button></div>
  {f'<a class="xl" href="{E(excel_name)}" download>&#8681; Download Excel</a>' if excel_name else ''}
  <span class="counts">Indicators: {E(count_txt)}</span>
</div>
<section class="panel" id="p-daily" role="tabpanel">
  <div class="sub">Last {len(daily.columns)} U.S. trading sessions, latest on the {latest_on}.</div>{legend}
  <div class="wrap fit">{_grid_table(daily, meta)}</div>
</section>
<section class="panel" id="p-weekly" role="tabpanel">
  <div class="sub">Last {len(weekly.columns)} completed U.S. trading weeks (last session of each week), latest on the {latest_on}
  &middot; week ending {E(wk.strftime('%a %b %-d, %Y') if wk else 'n/a')}.</div>{legend}
  <div class="wrap fit">{_grid_table(weekly, meta)}</div>
</section>
<section class="panel" id="p-quality" role="tabpanel">
  <div class="sub">Status of every indicator (click a column header to sort). Same content as data_quality_report.csv.</div>
  <div class="wrap fit">{_quality_table(quality)}</div>
</section>
<section class="panel" id="p-sources" role="tabpanel">
  <h2>Notes &amp; methodology</h2>{notes_html}
  <h2>Prediction markets</h2>
  <div class="sub">One contract per row, never merged across platforms. Rules are the platform's own resolution text.</div>
  <div class="wrap">{_simple_table(markets if markets is not None else pd.DataFrame(), [
      ("platform", "Platform"), ("market_id", "Market id"), ("question", "Question"), ("outcome", "Outcome"),
      ("status", "Status"), ("result", "Result"), ("close_time", "Closes"), ("probability_method", "Probability definition"),
      ("rules", "Resolution rules")], wide={"rules", "probability_method"}, mid={"question"})}</div>
  <h2>Raw data series</h2>
  <div class="sub">Every stored upstream series: coverage, last retrieval (UTC) and revisions kept as separate vintages.
  Full history with vintages: data/history/series/*.csv.</div>
  <div class="wrap">{_simple_table(sources if sources is not None else pd.DataFrame(), [
      ("series_key", "Series"), ("provider_name", "Provider"), ("source_series_id", "Source id"), ("name", "Name"),
      ("unit", "Unit"), ("frequency", "Frequency"), ("release_lag_days", "Release lag (d)"), ("n_rows", "Rows"),
      ("first_obs", "First obs"), ("last_obs", "Last obs"), ("last_retrieved", "Last retrieved"),
      ("n_revisions", "Revisions"), ("revision_policy", "Revision policy")], mid={"name"})}</div>
</section>
<div id="tip" role="tooltip"></div>
<script>{JS}</script>
</body></html>
"""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(doc, encoding="utf-8")
    return path
