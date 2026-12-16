import {useMemo} from 'react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from 'recharts';
import {formatCompactINR,formatINR} from './paymentHelpers';

const STATUS_COLORS={
  Paid:'#22C77A',
  Pending:'#E5AD43',
  Processing:'#3996F5',
  Overdue:'#EF5365',
  Failed:'#D9384D',
  'Partially Paid':'#9364F5',
  Refunded:'#60A5FA',
  Cancelled:'#737987'
};

function MoneyTooltip({active,payload,label}){
  if(!active||!payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <span className="chart-tooltip-label">{label}</span>
      {payload.map(entry=>(
        <strong className="chart-tooltip-value" key={entry.dataKey||entry.name} style={{color:entry.color||'#FFFFFF'}}>
          {entry.name}: {formatINR(entry.value)}
        </strong>
      ))}
    </div>
  );
}

function StatusTooltip({active,payload}){
  if(!active||!payload?.length) return null;
  const item=payload[0]?.payload;
  if(!item) return null;
  return (
    <div className="chart-tooltip">
      <span className="chart-tooltip-label">{item.status}</span>
      <strong className="chart-tooltip-value">
        {item.count} payment{item.count===1?'':'s'} ({formatINR(item.amount)})
      </strong>
    </div>
  );
}

export default function PaymentAnalytics({analytics,loading}){
  const monthlyTrends=analytics?.monthlyTrends||[];
  const departmentData=analytics?.departmentExpenditure||[];
  const providerData=analytics?.providerExpenditure||[];

  const statusData=useMemo(()=>{
    const raw=analytics?.statusDistribution||[];
    const totalCount=raw.reduce((sum,s)=>sum+Number(s.count||0),0);
    return raw.map(s=>({
      ...s,
      fill:STATUS_COLORS[s.status]||'#888BA0',
      pct:totalCount>0?Math.round((Number(s.count||0)/totalCount)*100):0
    }));
  },[analytics]);

  const totalDistAmount=useMemo(
    ()=>statusData.reduce((sum,s)=>sum+Number(s.amount||0),0),
    [statusData]
  );

  if(loading){
    return (
      <div className="payment-analytics-grid">
        {[1,2,3,4].map(n=>(
          <section className="panel chart-panel payment-chart-card" key={n}>
            <div className="skeleton-line title"/>
            <div className="skeleton-chart"/>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="payment-analytics-grid">
      <section className="panel chart-panel payment-chart-card">
        <div className="panel-heading">
          <div>
            <h2>Monthly Payment Trends</h2>
            <small>Confirmed paid vs. scheduled billed volume</small>
          </div>
        </div>
        {monthlyTrends.length?(
          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlyTrends} margin={{top:10,right:12,left:-8,bottom:0}}>
                <defs>
                  <linearGradient id="payGoldFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#E5AD43" stopOpacity={0.32}/>
                    <stop offset="100%" stopColor="#E5AD43" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="payGreenFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#22C77A" stopOpacity={0.28}/>
                    <stop offset="100%" stopColor="#22C77A" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#292C35" strokeDasharray="3 3" vertical={false}/>
                <XAxis dataKey="label" stroke="#737987" tick={{fill:'#737987',fontSize:11}} tickLine={false} axisLine={false}/>
                <YAxis stroke="#737987" tick={{fill:'#737987',fontSize:11}} tickLine={false} axisLine={false} tickFormatter={formatCompactINR}/>
                <Tooltip content={<MoneyTooltip/>}/>
                <Area type="monotone" name="Billed" dataKey="billedAmount" stroke="#E5AD43" strokeWidth={2} fill="url(#payGoldFill)" animationDuration={400}/>
                <Area type="monotone" name="Paid" dataKey="paidAmount" stroke="#22C77A" strokeWidth={2.4} fill="url(#payGreenFill)" animationDuration={400}/>
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ):(
          <div className="empty-chart">Record payments to view monthly cashflow trends.</div>
        )}
      </section>

      <section className="panel chart-panel payment-chart-card">
        <div className="panel-heading">
          <div>
            <h2>Payment Status Distribution</h2>
            <small>Breakdown across all billing states</small>
          </div>
        </div>
        {statusData.length?(
          <div className="donut-layout">
            <div className="donut-ring-wrap">
              <ResponsiveContainer width="100%" height={206}>
                <PieChart>
                  <Pie
                    data={statusData}
                    dataKey="count"
                    nameKey="status"
                    innerRadius={58}
                    outerRadius={84}
                    paddingAngle={3}
                    stroke="none"
                    animationDuration={400}
                  >
                    {statusData.map(entry=>(
                      <Cell key={entry.status} fill={entry.fill}/>
                    ))}
                  </Pie>
                  <Tooltip content={<StatusTooltip/>}/>
                </PieChart>
              </ResponsiveContainer>
              <div className="donut-center">
                <strong>{formatCompactINR(totalDistAmount)}</strong>
                <span>Total Value</span>
              </div>
            </div>
            <div className="legend">
              {statusData.map(item=>(
                <div className="legend-row" key={item.status}>
                  <span className="legend-name">
                    <i style={{background:item.fill}}/>
                    <span>{item.status} ({item.count})</span>
                  </span>
                  <strong className="legend-pct">{item.pct}%</strong>
                </div>
              ))}
            </div>
          </div>
        ):(
          <div className="empty-chart">No payment status data in the selected range.</div>
        )}
      </section>

      <section className="panel chart-panel payment-chart-card">
        <div className="panel-heading">
          <div>
            <h2>Department-wise Expenditure</h2>
            <small>Total billed & confirmed spend by department</small>
          </div>
        </div>
        {departmentData.length?(
          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={departmentData} margin={{top:10,right:10,left:-8,bottom:0}}>
                <CartesianGrid stroke="#292C35" strokeDasharray="3 3" vertical={false}/>
                <XAxis dataKey="department" stroke="#737987" tick={{fill:'#A1A6B2',fontSize:11}} tickLine={false} axisLine={false}/>
                <YAxis stroke="#737987" tick={{fill:'#737987',fontSize:11}} tickLine={false} axisLine={false} tickFormatter={formatCompactINR}/>
                <Tooltip content={<MoneyTooltip/>} cursor={{fill:'rgba(255,255,255,0.03)'}}/>
                <Bar name="Billed" dataKey="billedAmount" fill="#E5AD43" radius={[6,6,0,0]} maxBarSize={34} animationDuration={400}/>
                <Bar name="Paid" dataKey="paidAmount" fill="#22C77A" radius={[6,6,0,0]} maxBarSize={34} animationDuration={400}/>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ):(
          <div className="empty-chart">Department expenditure will appear once payments are recorded.</div>
        )}
      </section>

      <section className="panel chart-panel payment-chart-card">
        <div className="panel-heading">
          <div>
            <h2>Provider-wise Expenditure</h2>
            <small>Top vendors by billing volume</small>
          </div>
        </div>
        {providerData.length?(
          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={providerData} layout="vertical" margin={{top:6,right:14,left:8,bottom:0}}>
                <CartesianGrid stroke="#292C35" strokeDasharray="3 3" horizontal={false}/>
                <XAxis type="number" stroke="#737987" tick={{fill:'#737987',fontSize:11}} tickLine={false} axisLine={false} tickFormatter={formatCompactINR}/>
                <YAxis type="category" dataKey="provider" width={95} stroke="#737987" tick={{fill:'#E4E6EC',fontSize:11}} tickLine={false} axisLine={false}/>
                <Tooltip content={<MoneyTooltip/>} cursor={{fill:'rgba(255,255,255,0.03)'}}/>
                <Bar name="Billed" dataKey="billedAmount" fill="#3996F5" radius={[0,6,6,0]} maxBarSize={20} animationDuration={400}/>
                <Bar name="Paid" dataKey="paidAmount" fill="#E5AD43" radius={[0,6,6,0]} maxBarSize={20} animationDuration={400}/>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ):(
          <div className="empty-chart">Provider comparison will appear once payments are recorded.</div>
        )}
      </section>
    </div>
  );
}
