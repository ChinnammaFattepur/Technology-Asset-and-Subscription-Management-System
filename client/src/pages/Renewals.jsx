import {useCallback,useEffect,useMemo,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {motion,useReducedMotion} from 'framer-motion';
import {
  CalendarClock,
  CalendarCheck2,
  CalendarRange,
  CalendarDays,
  CalendarX,
  Wallet,
  Search,
  RotateCcw,
  RefreshCw
} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import api from '../services/api';
import RenewalSchedule from '../components/renewals/RenewalSchedule';
import RenewalDetailModal,{formatINR,formatRenewalDate,getRenewalBadgeInfo} from '../components/renewals/RenewalDetailModal';
import '../styles/renewals.css';
import '../styles/module-search.css';

const UPCOMING_RANGES=[
  {id:'7d',label:'Next 7 Days'},
  {id:'15d',label:'Next 15 Days'},
  {id:'30d',label:'Next 30 Days'},
  {id:'60d',label:'Next 60 Days'},
  {id:'90d',label:'Next 90 Days'},
  {id:'custom',label:'Custom Date Range'}
];

export default function Renewals(){
  const {user}=useAuth();
  const reduceMotion=useReducedMotion();
  const [searchParams,setSearchParams]=useSearchParams();
  const canManage=['Super Admin','Manager'].includes(user?.role);

  const initialTab=searchParams.get('view')==='schedule'?'schedule':'upcoming';
  const [activeTab,setActiveTab]=useState(initialTab);

  const [summary,setSummary]=useState(null);
  const [upcomingItems,setUpcomingItems]=useState([]);
  const [scheduleItems,setScheduleItems]=useState([]);
  const [loadingUpcoming,setLoadingUpcoming]=useState(true);
  const [loadingSchedule,setLoadingSchedule]=useState(true);

  const [range,setRange]=useState('30d');
  const [customStart,setCustomStart]=useState('');
  const [customEnd,setCustomEnd]=useState('');
  const [search,setSearch]=useState('');
  const [providerFilter,setProviderFilter]=useState('');
  const [departmentFilter,setDepartmentFilter]=useState('');
  const [expiredOnly,setExpiredOnly]=useState(false);
  const [error,setError]=useState('');

  const [selectedItem,setSelectedItem]=useState(null);

  useEffect(()=>{
    const view=searchParams.get('view');
    if(view==='schedule') setActiveTab('schedule');
    else setActiveTab('upcoming');
  },[searchParams]);

  const loadSummary=useCallback(async()=>{
    try{
      const r=await api.get('/renewals/summary');
      setSummary(r.data);
    }catch(e){
      setError(e.response?.data?.message||'Unable to load renewals summary');
    }
  },[]);

  const loadUpcoming=useCallback(async()=>{
    if(range==='custom'&&customStart&&customEnd&&new Date(customEnd)<new Date(customStart)){
      setError('Custom end date cannot be earlier than start date.');
      setUpcomingItems([]);
      setLoadingUpcoming(false);
      return;
    }

    setLoadingUpcoming(true);
    setError('');
    try{
      const params={
        scope:expiredOnly?'expired':'upcoming',
        range
      };
      if(range==='custom'){
        if(customStart) params.startDate=customStart;
        if(customEnd) params.endDate=customEnd;
      }
      if(search.trim()) params.search=search.trim();
      if(providerFilter) params.provider=providerFilter;
      if(departmentFilter) params.department=departmentFilter;

      const r=await api.get('/renewals',{params});
      setUpcomingItems(r.data.items||[]);
    }catch(e){
      setError(e.response?.data?.message||'Unable to load upcoming renewals');
    }finally{
      setLoadingUpcoming(false);
    }
  },[range,customStart,customEnd,search,providerFilter,departmentFilter,expiredOnly]);

  const loadSchedule=useCallback(async()=>{
    setLoadingSchedule(true);
    try{
      const r=await api.get('/renewals',{params:{scope:'schedule'}});
      setScheduleItems(r.data.items||[]);
    }catch(e){
      setError(e.response?.data?.message||'Unable to load renewal schedule');
    }finally{
      setLoadingSchedule(false);
    }
  },[]);

  useEffect(()=>{
    loadSummary();
    loadSchedule();
  },[loadSummary,loadSchedule]);

  useEffect(()=>{
    loadUpcoming();
  },[loadUpcoming]);

  const summaryCards=useMemo(()=>[
    {
      label:'Total Upcoming Renewals',
      value:summary?.totalUpcomingRenewals??'—',
      icon:CalendarClock,
      tone:'gold',
      sub:'Active scheduled renewals',
      onClick:()=>{
        setExpiredOnly(false);
        setRange('90d');
        switchTab('upcoming');
      }
    },
    {
      label:'Renewals Due Today',
      value:summary?.dueToday??'—',
      icon:CalendarCheck2,
      tone:'orange',
      sub:'Due within today',
      onClick:()=>{
        const today=new Date().toISOString().slice(0,10);
        setExpiredOnly(false);
        setRange('custom');
        setCustomStart(today);
        setCustomEnd(today);
        switchTab('upcoming');
      }
    },
    {
      label:'Renewals Due This Week',
      value:summary?.dueThisWeek??'—',
      icon:CalendarRange,
      tone:'blue',
      sub:'Next 7 days',
      onClick:()=>{
        setExpiredOnly(false);
        setRange('7d');
        switchTab('upcoming');
      }
    },
    {
      label:'Renewals Due This Month',
      value:summary?.dueThisMonth??'—',
      icon:CalendarDays,
      tone:'green',
      sub:'Current calendar month',
      onClick:()=>{
        setExpiredOnly(false);
        setRange('30d');
        switchTab('upcoming');
      }
    },
    {
      label:'Expired Subscriptions',
      value:summary?.expiredSubscriptions??'—',
      icon:CalendarX,
      tone:'red',
      sub:'Overdue or expired',
      onClick:()=>{
        setExpiredOnly(true);
        switchTab('upcoming');
      }
    },
    {
      label:'Total Renewal Expenditure',
      value:summary?formatINR(summary.totalRenewalExpenditure):'—',
      icon:Wallet,
      tone:'purple',
      sub:'Total upcoming commitment',
      onClick:()=>switchTab('schedule')
    }
  ],[summary]);

  function switchTab(tab){
    setActiveTab(tab);
    if(tab==='schedule') setSearchParams({view:'schedule'});
    else setSearchParams({});
  }

  const providers=summary?.filters?.providers||[];
  const departments=summary?.filters?.departments||[];
  const hasFilters=Boolean(search.trim()||providerFilter||departmentFilter||range!=='30d'||expiredOnly);

  function resetFilters(){
    setSearch('');
    setProviderFilter('');
    setDepartmentFilter('');
    setRange('30d');
    setCustomStart('');
    setCustomEnd('');
    setExpiredOnly(false);
  }

  function handleRenewalUpdated(){
    loadSummary();
    loadUpcoming();
    loadSchedule();
  }

  return (
    <motion.div
      className="renewals-page"
      initial={{opacity:0,y:8}}
      animate={{opacity:1,y:0}}
      transition={{duration:0.24,ease:'easeInOut'}}
    >
      <div className="page-title-row renewals-header">
        <div>
          <h1>Renewals Management</h1>
          <p>Monitor upcoming subscription renewals, track schedules, and manage renewal timelines.</p>
        </div>

        <div className="segmented" role="tablist" aria-label="Renewals view switcher">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab==='upcoming'}
            className={activeTab==='upcoming'?'selected':''}
            onClick={()=>switchTab('upcoming')}
          >
            Upcoming Renewals
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab==='schedule'}
            className={activeTab==='schedule'?'selected':''}
            onClick={()=>switchTab('schedule')}
          >
            Renewal Schedule
          </button>
        </div>
      </div>

      <div className="renewals-kpi-grid">
        {summaryCards.map((card,i)=>{
          const Icon=card.icon;
          return (
            <motion.button
              type="button"
              key={card.label}
              className={`stat-card renewal-kpi ${card.tone}`}
              onClick={card.onClick}
              initial={{opacity:0,y:10}}
              animate={{opacity:1,y:0}}
              transition={{duration:reduceMotion?0:0.25,delay:reduceMotion?0:i*0.04,ease:'easeInOut'}}
              whileHover={reduceMotion?undefined:{y:-3,transition:{duration:0.22,ease:'easeOut'}}}
            >
              <div className="stat-icon">
                <Icon size={19}/>
              </div>
              <div className="stat-copy">
                <span className="stat-label">{card.label}</span>
                <strong className="stat-value">{card.value}</strong>
                <small className="stat-sub">{card.sub}</small>
              </div>
            </motion.button>
          );
        })}
      </div>

      {error&&<p className="error-text">{error}</p>}

      {activeTab==='upcoming'?(
        <section className="panel upcoming-renewals-panel">
          <div className="panel-heading">
            <h2>
              {expiredOnly?'Expired Subscriptions':'Upcoming Renewals'}
              <small> ({upcomingItems.length} matching records)</small>
            </h2>
            <div className="upcoming-mode-actions">
              <button
                type="button"
                className={`ghost-btn compact${expiredOnly?' active-filter':''}`}
                onClick={()=>setExpiredOnly(v=>!v)}
              >
                {expiredOnly?'Show Upcoming Renewals':'Filter Expired Only'}
              </button>
            </div>
          </div>

          {!expiredOnly&&(
            <div className="range-pills-row" role="group" aria-label="Predefined renewal date filters">
              {UPCOMING_RANGES.map(opt=>(
                <button
                  key={opt.id}
                  type="button"
                  className={`range-pill${range===opt.id?' active':''}`}
                  onClick={()=>setRange(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {!expiredOnly&&range==='custom'&&(
            <div className="custom-range-bar">
              <label>
                <span>From Date</span>
                <input type="date" value={customStart} onChange={e=>setCustomStart(e.target.value)}/>
              </label>
              <label>
                <span>To Date</span>
                <input type="date" value={customEnd} onChange={e=>setCustomEnd(e.target.value)}/>
              </label>
            </div>
          )}

          <div className="list-toolbar services-toolbar">
            <div className="search compact">
              <Search size={16}/>
              <input
                value={search}
                onChange={e=>setSearch(e.target.value)}
                placeholder="Search service name, provider, department..."
                aria-label="Search upcoming renewals"
              />
            </div>

            <div className="filter-controls">
              <select
                className="filter-select"
                value={providerFilter}
                onChange={e=>setProviderFilter(e.target.value)}
                aria-label="Filter by provider"
              >
                <option value="">All Providers</option>
                {providers.map(p=><option key={p} value={p}>{p}</option>)}
              </select>

              <select
                className="filter-select"
                value={departmentFilter}
                onChange={e=>setDepartmentFilter(e.target.value)}
                aria-label="Filter by department"
              >
                <option value="">All Departments</option>
                {departments.map(d=><option key={d} value={d}>{d}</option>)}
              </select>

              {hasFilters&&(
                <button type="button" className="ghost-btn compact" onClick={resetFilters}>
                  <RotateCcw size={13}/> Reset
                </button>
              )}
            </div>
          </div>

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Service / Provider</th>
                  <th>Department</th>
                  <th>Plan / Cycle</th>
                  <th>Renewal Date</th>
                  <th>Amount</th>
                  <th>Assigned Owner</th>
                  <th>Auto-Renewal</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {loadingUpcoming?(
                  <tr>
                    <td colSpan="8" className="empty-row">Loading renewals...</td>
                  </tr>
                ):upcomingItems.length?(
                  upcomingItems.map(s=>{
                    const badge=getRenewalBadgeInfo(s);
                    return (
                      <tr
                        key={s._id}
                        className="clickable-row"
                        onClick={()=>setSelectedItem(s)}
                      >
                        <td>
                          <div className="service-cell">
                            <span className="service-emblem" style={{background:'rgba(229,173,67,0.14)',color:'#E5AD43'}}>
                              {(s.provider||s.name||'S').slice(0,1).toUpperCase()}
                            </span>
                            <div>
                              <b>{s.name}</b>
                              <small>{s.provider}</small>
                            </div>
                          </div>
                        </td>
                        <td>{s.department||'Unassigned'}</td>
                        <td>
                          <div className="plan-cell">
                            <span>{s.plan||'—'}</span>
                            <small>{s.billingCycle||'Yearly'}</small>
                          </div>
                        </td>
                        <td>{formatRenewalDate(s.renewalDate)}</td>
                        <td className="amount-cell">{formatINR(s.amount)}</td>
                        <td>{s.owner?.name||'Unassigned'}</td>
                        <td>
                          <span className={`auto-pill${s.autoRenew?' on':''}`}>
                            <RefreshCw size={11}/> {s.autoRenew?'Auto-Renew':'Manual'}
                          </span>
                        </td>
                        <td>
                          <span className={`status ${badge.cls}`}>{badge.label}</span>
                        </td>
                      </tr>
                    );
                  })
                ):(
                  <tr>
                    <td colSpan="8" className="empty-row">
                      {hasFilters
                        ?'No renewals match the selected timeframe or filters.'
                        :'No upcoming renewals found. Add renewal dates to your services to track them here.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      ):(
        <RenewalSchedule
          items={scheduleItems}
          loading={loadingSchedule}
          onSelectItem={setSelectedItem}
        />
      )}

      <RenewalDetailModal
        item={selectedItem}
        canManage={canManage}
        onClose={()=>setSelectedItem(null)}
        onUpdated={handleRenewalUpdated}
      />
    </motion.div>
  );
}
