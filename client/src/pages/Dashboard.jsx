import {useEffect,useMemo,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {AnimatePresence,motion} from 'framer-motion';
import {
  Layers,
  CheckCircle2,
  CalendarX,
  RefreshCw,
  Wallet,
  Calendar,
  ChevronDown,
  MoreHorizontal,
  ArrowRight,
  Clock,
  Plus,
  AlertCircle,
  Activity
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie
} from 'recharts';
import {useAuth} from '../context/AuthContext';
import api from '../services/api';

const CATEGORY_COLORS=['#E5AD43','#397FE8','#16B8A6','#F08C38','#9364F5','#888BA0'];
const SERVICE_BADGE_COLORS=['#397FE8','#F08C38','#16B8A6','#9364F5','#E5AD43','#EF5365'];
const DATE_RANGES=[
  {id:'12m',label:'Last 12 Months',months:12},
  {id:'6m',label:'Last 6 Months',months:6},
  {id:'30d',label:'Last 30 Days',months:1}
];

function formatCompactINR(val){
  const n=Number(val||0);
  if(n===0) return '₹0';
  if(n>=10000000) return `₹${(n/10000000).toFixed(1).replace(/\.0$/,'')}Cr`;
  if(n>=100000) return `₹${(n/100000).toFixed(1).replace(/\.0$/,'')}L`;
  if(n>=1000) return `₹${Math.round(n/1000)}K`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

function formatFullINR(val){
  return `₹${Math.round(Number(val||0)).toLocaleString('en-IN')}`;
}

function formatShortDate(dateStr){
  if(!dateStr) return '—';
  const d=new Date(dateStr);
  if(Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
}

function formatRelativeTime(dateStr){
  if(!dateStr) return 'Recently';
  const diffMs=Date.now()-new Date(dateStr).getTime();
  if(Number.isNaN(diffMs)||diffMs<0) return 'Just now';
  const mins=Math.floor(diffMs/60000);
  if(mins<1) return 'Just now';
  if(mins<60) return `${mins} minute${mins===1?'':'s'} ago`;
  const hrs=Math.floor(mins/60);
  if(hrs<24) return `${hrs} hour${hrs===1?'':'s'} ago`;
  const days=Math.floor(hrs/24);
  if(days<30) return `${days} day${days===1?'':'s'} ago`;
  return formatShortDate(dateStr);
}

function getRenewalBadge(service){
  if(service.status==='Expired') return {label:'Expired',cls:'danger'};
  if(service.renewalDate){
    const now=new Date();
    const renewal=new Date(service.renewalDate);
    const diffDays=(renewal.getTime()-now.getTime())/(1000*60*60*24);
    if(diffDays<0) return {label:'Expired',cls:'danger'};
    if(diffDays<=14) return {label:'Due Soon',cls:'due'};
  }
  return {label:'Upcoming',cls:'upcoming'};
}

function TrendTooltip({active,payload,label,mode}){
  if(!active||!payload?.length) return null;
  const item=payload[0];
  return (
    <div className="chart-tooltip">
      <span className="chart-tooltip-label">{item?.payload?.fullLabel||label}</span>
      <strong className="chart-tooltip-value">
        {mode==='spend'?formatFullINR(item.value):`${item.value} service${item.value===1?'':'s'}`}
      </strong>
    </div>
  );
}

function CategoryTooltip({active,payload}){
  if(!active||!payload?.length) return null;
  const item=payload[0]?.payload;
  if(!item) return null;
  return (
    <div className="chart-tooltip">
      <span className="chart-tooltip-label">{item.name}</span>
      <strong className="chart-tooltip-value">{formatFullINR(item.value)} ({item.pct}%)</strong>
    </div>
  );
}

export default function Dashboard(){
  const {user}=useAuth();
  const [data,setData]=useState(null);
  const [services,setServices]=useState([]);
  const [loadError,setLoadError]=useState('');
  const [reloadKey,setReloadKey]=useState(0);
  const [chartMode,setChartMode]=useState('spend');
  const [dateRange,setDateRange]=useState(DATE_RANGES[0]);
  const [rangeOpen,setRangeOpen]=useState(false);
  const rangeRef=useRef(null);

  useEffect(()=>{
    let active=true;
    setLoadError('');
    Promise.allSettled([api.get('/dashboard/summary'),api.get('/services?limit=100')]).then(([summaryResult,servicesResult])=>{
      if(!active)return;
      if(summaryResult.status==='fulfilled')setData(summaryResult.value.data);
      if(servicesResult.status==='fulfilled')setServices(servicesResult.value.data.items||[]);
      const failure=[summaryResult,servicesResult].find(result=>result.status==='rejected');
      if(failure)setLoadError(failure.reason?.response?.data?.message||'Some dashboard information could not be loaded.');
    });
    return ()=>{active=false};
  },[reloadKey]);

  useEffect(()=>{
    const onClickOutside=e=>{
      if(rangeRef.current&&!rangeRef.current.contains(e.target)) setRangeOpen(false);
    };
    const onEscape=e=>{
      if(e.key==='Escape') setRangeOpen(false);
    };
    document.addEventListener('mousedown',onClickOutside);
    window.addEventListener('keydown',onEscape);
    return ()=>{
      document.removeEventListener('mousedown',onClickOutside);
      window.removeEventListener('keydown',onEscape);
    };
  },[]);

  const cards=[
    {
      label:'Total Services',
      value:data?.totalServices??'—',
      icon:Layers,
      tone:'gold',
      sub:'Live database metric',
      up:true
    },
    {
      label:'Active Subscriptions',
      value:data?.activeSubscriptions??'—',
      icon:CheckCircle2,
      tone:'green',
      sub:'Live database metric',
      up:true
    },
    {
      label:'Expired Services',
      value:data?.expiredServices??'—',
      icon:CalendarX,
      tone:'red',
      sub:'Requires attention',
      up:false
    },
    {
      label:'Upcoming Renewals',
      value:data?.upcomingRenewals??'—',
      icon:RefreshCw,
      tone:'orange',
      sub:'Next 30 days',
      up:null
    },
    {
      label:'Monthly Expenditure',
      value:data?formatFullINR(data.monthlyExpenditure):'—',
      icon:Wallet,
      tone:'purple',
      sub:'Active spend',
      up:true
    }
  ];

  const trendData=useMemo(()=>{
    const now=new Date();
    if(dateRange.id==='30d'){
      const weeks=[];
      for(let w=3;w>=0;w--){
        const end=new Date(now);
        end.setDate(now.getDate()-w*7);
        const start=new Date(end);
        start.setDate(end.getDate()-6);
        const matching=services.filter(s=>{
          const refDate=new Date(s.startDate||s.createdAt||0);
          if(Number.isNaN(refDate.getTime())) return false;
          return s.status!=='Cancelled'&&refDate<=end&&(s.billingCycle==='Monthly'||refDate>=start);
        });
        weeks.push({
          label:`Wk ${4-w}`,
          fullLabel:`${start.toLocaleDateString('en-GB',{day:'2-digit',month:'short'})} - ${end.toLocaleDateString('en-GB',{day:'2-digit',month:'short'})}`,
          spend:matching.reduce((acc,s)=>acc+Number(s.amount||0),0),
          services:matching.length
        });
      }
      return weeks;
    }

    const monthCount=dateRange.months;
    const buckets=[];
    for(let i=monthCount-1;i>=0;i--){
      const d=new Date(now.getFullYear(),now.getMonth()-i,1);
      const monthEnd=new Date(d.getFullYear(),d.getMonth()+1,0,23,59,59);
      const label=d.toLocaleDateString('en-US',{month:'short'});
      const fullLabel=d.toLocaleDateString('en-US',{month:'short',year:'numeric'});

      const matching=services.filter(s=>{
        if(s.status==='Cancelled') return false;
        const start=new Date(s.startDate||s.createdAt||0);
        if(Number.isNaN(start.getTime())||start>monthEnd) return false;
        if(s.billingCycle==='Monthly') return s.status==='Active'||(s.renewalDate&&new Date(s.renewalDate)>=d);
        return start.getFullYear()===d.getFullYear()&&start.getMonth()===d.getMonth();
      });

      buckets.push({
        label,
        fullLabel,
        spend:matching.reduce((acc,s)=>acc+Number(s.amount||0),0),
        services:matching.length
      });
    }
    return buckets;
  },[services,dateRange]);

  const categoryData=useMemo(()=>{
    const raw=data?.category||[];
    const total=raw.reduce((sum,item)=>sum+Number(item.amount||0),0);
    return raw.map((item,i)=>{
      const val=Number(item.amount||0);
      return {
        name:item._id||'Other',
        value:val,
        fill:CATEGORY_COLORS[i%CATEGORY_COLORS.length],
        pct:total>0?Math.round((val/total)*100):0
      };
    });
  },[data]);

  const annualSpend=useMemo(()=>Number(data?.monthlyExpenditure||0)*12,[data]);

  const upcomingRows=useMemo(()=>{
    const now=new Date();
    const soon=new Date();
    soon.setDate(now.getDate()+30);
    return services
      .filter(s=>{
        if(s.status==='Cancelled'||!s.renewalDate) return false;
        const rDate=new Date(s.renewalDate);
        return rDate>=now&&rDate<=soon;
      })
      .sort((a,b)=>new Date(a.renewalDate)-new Date(b.renewalDate))
      .slice(0,5);
  },[services]);

  const recentActivities=useMemo(()=>{
    return [...services]
      .sort((a,b)=>new Date(b.updatedAt||b.createdAt||0)-new Date(a.updatedAt||a.createdAt||0))
      .slice(0,4)
      .map(s=>{
        const isExpired=s.status==='Expired';
        const isUpcoming=s.status==='Upcoming';
        const isUpdated=s.updatedAt&&s.createdAt&&new Date(s.updatedAt).getTime()-new Date(s.createdAt).getTime()>60000;
        let tone='green';
        let Icon=CheckCircle2;
        let title=`Subscription active: ${s.name}`;

        if(isExpired){
          tone='red';
          Icon=AlertCircle;
          title=`Service expired: ${s.name}`;
        }else if(isUpcoming){
          tone='orange';
          Icon=RefreshCw;
          title=`Renewal scheduled: ${s.name}`;
        }else if(!isUpdated){
          tone='gold';
          Icon=Plus;
          title=`Service added: ${s.name}`;
        }else{
          tone='blue';
          Icon=Activity;
          title=`Subscription updated: ${s.name}`;
        }

        return {
          id:s._id,
          tone,
          Icon,
          title,
          detail:`${s.provider}${s.plan?` (${s.plan})`:''}`,
          meta:`${s.department||'Unassigned'} • ${formatRelativeTime(s.updatedAt||s.createdAt)}`
        };
      });
  },[services]);

  return (
    <motion.div
      className="dashboard-page"
      initial={{opacity:0,y:8}}
      animate={{opacity:1,y:0}}
      transition={{duration:0.25,ease:'easeInOut'}}
    >
      {loadError&&<div className="feedback-banner error" role="alert"><span>{loadError}</span><button type="button" className="ghost-btn compact" onClick={()=>setReloadKey(value=>value+1)}>Retry</button></div>}
      <div className="welcome-row">
        <div>
          <h1>
            Good Morning, <em>{user?.role||'Super Admin'}</em> <span className="wave-emoji" aria-hidden="true">👋</span>
          </h1>
          <p>Company-wide overview of technology assets, subscriptions and renewals.</p>
        </div>

        <div className="date-range-wrap" ref={rangeRef}>
          <motion.button
            type="button"
            className="date-button"
            onClick={()=>setRangeOpen(v=>!v)}
            whileTap={{scale:0.98}}
            aria-expanded={rangeOpen}
          >
            <Calendar size={15}/>
            <span>{dateRange.label}</span>
            <ChevronDown size={14} className={`range-chevron${rangeOpen?' open':''}`}/>
          </motion.button>

          <AnimatePresence>
            {rangeOpen&&(
              <motion.div
                className="date-dropdown"
                initial={{opacity:0,y:6,scale:0.97}}
                animate={{opacity:1,y:0,scale:1}}
                exit={{opacity:0,y:6,scale:0.97}}
                transition={{duration:0.18,ease:'easeInOut'}}
              >
                {DATE_RANGES.map(opt=>(
                  <button
                    key={opt.id}
                    type="button"
                    className={`date-option${opt.id===dateRange.id?' active':''}`}
                    onClick={()=>{
                      setDateRange(opt);
                      setRangeOpen(false);
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="stats-grid">
        {cards.map((card,i)=>{
          const Icon=card.icon;
          return (
            <motion.div
              className={`stat-card ${card.tone}`}
              key={card.label}
              initial={{opacity:0,y:12}}
              animate={{opacity:1,y:0}}
              transition={{duration:0.28,delay:i*0.05,ease:'easeInOut'}}
              whileHover={{y:-3,transition:{duration:0.2}}}
            >
              <div className="stat-icon">
                <Icon size={20}/>
              </div>
              <div className="stat-copy">
                <span className="stat-label">{card.label}</span>
                <strong className="stat-value">{card.value}</strong>
                <small className={`stat-sub${card.up===false?' down':''}`}>
                  {card.up===true&&<span className="trend-up">▲</span>}
                  {card.up===false&&<span className="trend-down">▼</span>}
                  <span>{card.sub}</span>
                </small>
              </div>
            </motion.div>
          );
        })}
      </div>

      <div className="analytics-grid">
        <section className="panel chart-panel">
          <div className="panel-heading">
            <h2>Monthly Expenditure Trend</h2>
            <div className="segmented" role="tablist" aria-label="Chart metric mode">
              <button
                type="button"
                role="tab"
                aria-selected={chartMode==='spend'}
                className={chartMode==='spend'?'selected':''}
                onClick={()=>setChartMode('spend')}
              >
                Spend
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chartMode==='services'}
                className={chartMode==='services'?'selected':''}
                onClick={()=>setChartMode('services')}
              >
                Services
              </button>
            </div>
          </div>

          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{top:10,right:10,left:-10,bottom:0}}>
                <defs>
                  <linearGradient id="goldFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#E5AD43" stopOpacity={0.34}/>
                    <stop offset="100%" stopColor="#E5AD43" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#292C35" strokeDasharray="3 3" vertical={false}/>
                <XAxis
                  dataKey="label"
                  stroke="#737987"
                  tick={{fill:'#737987',fontSize:11}}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="#737987"
                  tick={{fill:'#737987',fontSize:11}}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  tickFormatter={v=>chartMode==='spend'?formatCompactINR(v):v}
                />
                <Tooltip
                  cursor={{stroke:'#382B17',strokeWidth:1}}
                  content={<TrendTooltip mode={chartMode}/>}
                />
                <Area
                  type="monotone"
                  dataKey={chartMode}
                  stroke="#E5AD43"
                  strokeWidth={2.5}
                  fill="url(#goldFill)"
                  dot={{r:3.5,fill:'#F2C66D',stroke:'#E5AD43',strokeWidth:2}}
                  activeDot={{r:5.5,fill:'#FFFFFF',stroke:'#E5AD43',strokeWidth:2.5}}
                  animationDuration={400}
                />
              </AreaChart>
            </ResponsiveContainer>
            {services.length===0&&(
              <div className="chart-empty-hint">Add services to populate live monthly expenditure data.</div>
            )}
          </div>
        </section>

        <section className="panel category-panel">
          <div className="panel-heading">
            <h2>Expenditure by Category</h2>
            <Link to="/dashboard/providers" className="panel-more" aria-label="View categories">
              <MoreHorizontal size={18}/>
            </Link>
          </div>

          {categoryData.length?(
            <div className="donut-layout">
              <div className="donut-ring-wrap">
                <ResponsiveContainer width="100%" height={206}>
                  <PieChart>
                    <Pie
                      data={categoryData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={60}
                      outerRadius={86}
                      paddingAngle={3}
                      stroke="none"
                      animationDuration={400}
                    />
                    <Tooltip content={<CategoryTooltip/>}/>
                  </PieChart>
                </ResponsiveContainer>
                <div className="donut-center">
                  <strong>{formatCompactINR(annualSpend)}</strong>
                  <span>Annual Spend</span>
                </div>
              </div>

              <div className="legend">
                {categoryData.map(item=>(
                  <div className="legend-row" key={item.name}>
                    <span className="legend-name">
                      <i style={{background:item.fill}}/>
                      <span>{item.name}</span>
                    </span>
                    <strong className="legend-pct">{item.pct}%</strong>
                  </div>
                ))}
              </div>
            </div>
          ):(
            <div className="empty-chart">
              <span>Category breakdown will appear when services are added.</span>
            </div>
          )}
        </section>
      </div>

      <div className="bottom-grid">
        <section className="panel renewal-panel">
          <div className="panel-heading">
            <h2>
              Upcoming Renewals <small>(Next 30 Days)</small>
            </h2>
            <Link to="/dashboard/renewals" className="view-all-link">
              View All <ArrowRight size={13}/>
            </Link>
          </div>

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Service / Provider</th>
                  <th>Department</th>
                  <th>Plan</th>
                  <th>Next Renewal</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {upcomingRows.length?(
                  upcomingRows.map((s,idx)=>{
                    const badge=getRenewalBadge(s);
                    const emblemColor=SERVICE_BADGE_COLORS[idx%SERVICE_BADGE_COLORS.length];
                    return (
                      <tr key={s._id}>
                        <td>
                          <div className="service-cell">
                            <span className="service-emblem" style={{background:`${emblemColor}22`,color:emblemColor}}>
                              {(s.provider||s.name||'S').slice(0,1).toUpperCase()}
                            </span>
                            <div>
                              <b>{s.name}</b>
                              <small>{s.provider}</small>
                            </div>
                          </div>
                        </td>
                        <td>{s.department||'Unassigned'}</td>
                        <td>{s.plan||'—'}</td>
                        <td>{formatShortDate(s.renewalDate)}</td>
                        <td className="amount-cell">{formatFullINR(s.amount)}</td>
                        <td>
                          <span className={`status ${badge.cls}`}>{badge.label}</span>
                        </td>
                      </tr>
                    );
                  })
                ):(
                  <tr>
                    <td colSpan="6" className="empty-row">
                      No upcoming renewals in the next 30 days. Add services with renewal dates to populate this table.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel activity-panel">
          <div className="panel-heading">
            <h2>Recent Activity</h2>
            <Link to="/dashboard/audit-logs" className="view-all-link">
              View All <ArrowRight size={13}/>
            </Link>
          </div>

          {recentActivities.length?(
            <div className="activity-list">
              {recentActivities.map(act=>{
                const Icon=act.Icon;
                return (
                  <div className="activity-item" key={act.id}>
                    <span className={`activity-icon ${act.tone}`}>
                      <Icon size={15}/>
                    </span>
                    <div className="activity-copy">
                      <b>{act.title}</b>
                      <span>{act.detail}</span>
                      <small>{act.meta}</small>
                    </div>
                  </div>
                );
              })}
            </div>
          ):(
            <div className="empty-activity">
              <Clock size={22}/>
              <b>No activity recorded yet</b>
              <span>Service additions, renewals, and updates will appear here automatically.</span>
            </div>
          )}
        </section>
      </div>
    </motion.div>
  );
}
