import {useMemo,useState} from 'react';
import {AnimatePresence,motion} from 'framer-motion';
import {
  Calendar as CalendarIcon,
  List,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  User,
  Building2
} from 'lucide-react';
import {formatINR,formatRenewalDate,getRenewalBadgeInfo} from './RenewalDetailModal';

const WEEKDAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

function dateKey(date){
  const d=new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function getMonthGridDays(anchor){
  const year=anchor.getFullYear();
  const month=anchor.getMonth();
  const firstDay=new Date(year,month,1);
  const lastDay=new Date(year,month+1,0);
  const startOffset=firstDay.getDay();
  const totalCells=Math.ceil((startOffset+lastDay.getDate())/7)*7;
  const cells=[];
  for(let i=0;i<totalCells;i++){
    const d=new Date(year,month,1-startOffset+i);
    cells.push({
      date:d,
      key:dateKey(d),
      inCurrentMonth:d.getMonth()===month
    });
  }
  return cells;
}

function getWeekDays(anchor){
  const start=new Date(anchor.getFullYear(),anchor.getMonth(),anchor.getDate()-anchor.getDay());
  return Array.from({length:7},(_,i)=>{
    const d=new Date(start.getFullYear(),start.getMonth(),start.getDate()+i);
    return {date:d,key:dateKey(d)};
  });
}

export default function RenewalSchedule({items=[],loading=false,onSelectItem}){
  const [viewMode,setViewMode]=useState('calendar');
  const [periodMode,setPeriodMode]=useState('month');
  const [cursor,setCursor]=useState(()=>new Date());

  const todayKey=dateKey(new Date());

  const itemsByDay=useMemo(()=>{
    const map=new Map();
    items.forEach(item=>{
      if(!item.renewalDate) return;
      const k=dateKey(item.renewalDate);
      if(!map.has(k)) map.set(k,[]);
      map.get(k).push(item);
    });
    return map;
  },[items]);

  const monthDays=useMemo(()=>getMonthGridDays(cursor),[cursor]);
  const weekDays=useMemo(()=>getWeekDays(cursor),[cursor]);

  const periodRange=useMemo(()=>{
    if(periodMode==='month'){
      const start=new Date(cursor.getFullYear(),cursor.getMonth(),1,0,0,0,0);
      const end=new Date(cursor.getFullYear(),cursor.getMonth()+1,0,23,59,59,999);
      const label=cursor.toLocaleDateString('en-US',{month:'long',year:'numeric'});
      return {start,end,label};
    }
    if(periodMode==='week'){
      const start=new Date(weekDays[0].date);
      start.setHours(0,0,0,0);
      const end=new Date(weekDays[6].date);
      end.setHours(23,59,59,999);
      const label=`${start.toLocaleDateString('en-GB',{day:'2-digit',month:'short'})} – ${end.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})}`;
      return {start,end,label};
    }
    const start=new Date(cursor.getFullYear(),cursor.getMonth(),cursor.getDate(),0,0,0,0);
    const end=new Date(cursor.getFullYear(),cursor.getMonth(),cursor.getDate(),23,59,59,999);
    const label=cursor.toLocaleDateString('en-GB',{weekday:'short',day:'2-digit',month:'short',year:'numeric'});
    return {start,end,label};
  },[cursor,periodMode,weekDays]);

  const periodItems=useMemo(()=>{
    return items
      .filter(item=>{
        if(!item.renewalDate) return false;
        const d=new Date(item.renewalDate);
        return d>=periodRange.start&&d<=periodRange.end;
      })
      .sort((a,b)=>new Date(a.renewalDate)-new Date(b.renewalDate));
  },[items,periodRange]);

  function stepPeriod(direction){
    setCursor(prev=>{
      const d=new Date(prev);
      if(periodMode==='month') d.setMonth(d.getMonth()+direction);
      else if(periodMode==='week') d.setDate(d.getDate()+direction*7);
      else d.setDate(d.getDate()+direction);
      return d;
    });
  }

  return (
    <section className="panel renewal-schedule-panel">
      <div className="schedule-toolbar">
        <div className="schedule-title-group">
          <h2>Renewal Schedule</h2>
          <span className="schedule-count-pill">
            {periodItems.length} scheduled in {periodMode==='month'?'month':periodMode==='week'?'week':'day'}
          </span>
        </div>

        <div className="schedule-controls">
          <div className="segmented" role="tablist" aria-label="Schedule display mode">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode==='calendar'}
              className={viewMode==='calendar'?'selected':''}
              onClick={()=>setViewMode('calendar')}
            >
              <CalendarIcon size={13}/> Calendar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode==='list'}
              className={viewMode==='list'?'selected':''}
              onClick={()=>setViewMode('list')}
            >
              <List size={13}/> List
            </button>
          </div>

          <div className="segmented" role="tablist" aria-label="Schedule granularity">
            <button
              type="button"
              role="tab"
              aria-selected={periodMode==='month'}
              className={periodMode==='month'?'selected':''}
              onClick={()=>setPeriodMode('month')}
            >
              Monthly
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={periodMode==='week'}
              className={periodMode==='week'?'selected':''}
              onClick={()=>setPeriodMode('week')}
            >
              Weekly
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={periodMode==='day'}
              className={periodMode==='day'?'selected':''}
              onClick={()=>setPeriodMode('day')}
            >
              Daily
            </button>
          </div>

          <div className="calendar-nav">
            <button type="button" className="ghost-btn compact" onClick={()=>stepPeriod(-1)} aria-label="Previous period">
              <ChevronLeft size={14}/>
            </button>
            <span className="calendar-period-label">{periodRange.label}</span>
            <button type="button" className="ghost-btn compact" onClick={()=>stepPeriod(1)} aria-label="Next period">
              <ChevronRight size={14}/>
            </button>
            <button type="button" className="ghost-btn compact" onClick={()=>setCursor(new Date())}>
              Today
            </button>
          </div>
        </div>
      </div>

      {loading?(
        <div className="empty-chart">Loading renewal schedule...</div>
      ):(
        <AnimatePresence mode="wait">
          <motion.div
            key={`${viewMode}-${periodMode}`}
            initial={{opacity:0,y:6}}
            animate={{opacity:1,y:0}}
            exit={{opacity:0,y:-4}}
            transition={{duration:0.16,ease:'easeInOut'}}
          >
          {viewMode==='calendar'?(
        <>
          {periodMode==='month'&&(
            <div className="calendar-scroll-wrap">
              <div className="calendar-month-grid">
                {WEEKDAYS.map(day=>(
                  <div className="calendar-weekday" key={day}>{day}</div>
                ))}
                {monthDays.map(cell=>{
                  const dayItems=itemsByDay.get(cell.key)||[];
                  const isToday=cell.key===todayKey;
                  return (
                    <div
                      key={cell.key}
                      className={`calendar-cell${cell.inCurrentMonth?'':' muted'}${isToday?' today':''}`}
                    >
                      <div className="calendar-cell-head">
                        <span>{cell.date.getDate()}</span>
                        {dayItems.length>0&&<small>{dayItems.length}</small>}
                      </div>
                      <div className="calendar-cell-events">
                        {dayItems.slice(0,3).map(ev=>{
                          const badge=getRenewalBadgeInfo(ev);
                          return (
                            <button
                              key={ev._id}
                              type="button"
                              className={`calendar-event-pill ${badge.cls}`}
                              onClick={()=>onSelectItem(ev)}
                              title={`${ev.name} • ${ev.provider} • ${formatINR(ev.amount)}`}
                            >
                              <span className="event-name">{ev.name}</span>
                              <span className="event-amt">{formatINR(ev.amount)}</span>
                            </button>
                          );
                        })}
                        {dayItems.length>3&&(
                          <button
                            type="button"
                            className="calendar-more-btn"
                            onClick={()=>{
                              setCursor(cell.date);
                              setPeriodMode('day');
                            }}
                          >
                            +{dayItems.length-3} more
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {periodMode==='week'&&(
            <div className="calendar-week-grid">
              {weekDays.map(day=>{
                const dayItems=itemsByDay.get(day.key)||[];
                const isToday=day.key===todayKey;
                return (
                  <div key={day.key} className={`week-column${isToday?' today':''}`}>
                    <div className="week-column-head">
                      <span>{day.date.toLocaleDateString('en-US',{weekday:'short'})}</span>
                      <strong>{day.date.getDate()}</strong>
                    </div>
                    <div className="week-column-body">
                      {dayItems.length?dayItems.map(ev=>{
                        const badge=getRenewalBadgeInfo(ev);
                        return (
                          <button
                            key={ev._id}
                            type="button"
                            className="schedule-card-btn"
                            onClick={()=>onSelectItem(ev)}
                          >
                            <div className="schedule-card-top">
                              <b>{ev.name}</b>
                              <span className={`status ${badge.cls}`}>{badge.label}</span>
                            </div>
                            <small>{ev.provider} • {ev.department||'Unassigned'}</small>
                            <div className="schedule-card-meta">
                              <span>{ev.plan||ev.billingCycle||'Yearly'}</span>
                              <strong>{formatINR(ev.amount)}</strong>
                            </div>
                          </button>
                        );
                      }):(
                        <span className="week-empty">No renewals</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {periodMode==='day'&&(
            <div className="daily-schedule-list">
              {periodItems.length?periodItems.map(ev=>{
                const badge=getRenewalBadgeInfo(ev);
                return (
                  <button
                    key={ev._id}
                    type="button"
                    className="daily-schedule-card"
                    onClick={()=>onSelectItem(ev)}
                  >
                    <div className="daily-card-main">
                      <div>
                        <div className="daily-card-title">
                          <b>{ev.name}</b>
                          <span className={`status ${badge.cls}`}>{badge.label}</span>
                          <span className={`auto-pill${ev.autoRenew?' on':''}`}>
                            <RefreshCw size={11}/> {ev.autoRenew?'Auto-Renew':'Manual'}
                          </span>
                        </div>
                        <p>{ev.provider} • {ev.plan||'Standard Plan'} • {ev.billingCycle||'Yearly'}</p>
                      </div>
                      <strong className="daily-card-amount">{formatINR(ev.amount)}</strong>
                    </div>
                    <div className="daily-card-foot">
                      <span><Building2 size={13}/> {ev.department||'Unassigned'}</span>
                      <span><User size={13}/> {ev.owner?.name||'Unassigned'}</span>
                      <span><CalendarIcon size={13}/> {formatRenewalDate(ev.renewalDate)}</span>
                    </div>
                  </button>
                );
              }):(
                <div className="empty-chart">
                  No renewals scheduled for {periodRange.label}.
                </div>
              )}
            </div>
          )}
        </>
      ):(
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Service</th>
                <th>Provider</th>
                <th>Department</th>
                <th>Plan</th>
                <th>Billing Cycle</th>
                <th>Renewal Date</th>
                <th>Amount</th>
                <th>Assigned Owner</th>
                <th>Renewal Status</th>
                <th>Auto-Renewal</th>
              </tr>
            </thead>
            <tbody>
              {periodItems.length?periodItems.map(s=>{
                const badge=getRenewalBadgeInfo(s);
                return (
                  <tr
                    key={s._id}
                    className="clickable-row"
                    onClick={()=>onSelectItem(s)}
                  >
                    <td><b>{s.name}</b></td>
                    <td>{s.provider}</td>
                    <td>{s.department||'Unassigned'}</td>
                    <td>{s.plan||'—'}</td>
                    <td>{s.billingCycle||'Yearly'}</td>
                    <td>{formatRenewalDate(s.renewalDate)}</td>
                    <td className="amount-cell">{formatINR(s.amount)}</td>
                    <td>{s.owner?.name||'Unassigned'}</td>
                    <td><span className={`status ${badge.cls}`}>{badge.label}</span></td>
                    <td>
                      <span className={`auto-pill${s.autoRenew?' on':''}`}>
                        {s.autoRenew?'Auto-Renew':'Manual'}
                      </span>
                    </td>
                  </tr>
                );
              }):(
                <tr>
                  <td colSpan="10" className="empty-row">
                    No renewals scheduled for {periodRange.label}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
          </motion.div>
        </AnimatePresence>
      )}
    </section>
  );
}
