import {useCallback,useEffect,useMemo,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {AnimatePresence,motion,useReducedMotion} from 'framer-motion';
import {
  CreditCard,
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  Wallet,
  Plus,
  FilePlus2,
  Download,
  Search,
  RotateCcw,
  Eye,
  Pencil,
  FileText,
  ChevronLeft,
  ChevronRight,
  List,
  GitCommitHorizontal,
  PlusCircle,
  X
} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import api from '../services/api';
import PaymentAnalytics from '../components/payments/PaymentAnalytics';
import PaymentFormModal from '../components/payments/PaymentFormModal';
import PaymentDetailModal from '../components/payments/PaymentDetailModal';
import InvoiceFormModal from '../components/payments/InvoiceFormModal';
import InvoicePreviewModal from '../components/payments/InvoicePreviewModal';
import {
  DATE_RANGE_FILTERS,
  downloadInvoicePdf,
  formatDateTime,
  formatINR,
  formatShortDate,
  getPaymentBadgeClass,
  INVOICE_STATUSES,
  isRecordOverdue,
  PAYMENT_METHODS,
  PAYMENT_STATUSES
} from '../components/payments/paymentHelpers';
import '../styles/payments.css';
import '../styles/module-search.css';

const SORT_OPTIONS=[
  {value:'date_desc',label:'Date (Newest)'},
  {value:'date_asc',label:'Date (Oldest)'},
  {value:'amount_desc',label:'Amount (High to Low)'},
  {value:'amount_asc',label:'Amount (Low to High)'}
];

export default function Payments(){
  const {user}=useAuth();
  const reduceMotion=useReducedMotion();
  const [searchParams,setSearchParams]=useSearchParams();
  const canManage=['Super Admin','Manager'].includes(user?.role);

  const viewParam=searchParams.get('view');
  const activeView=viewParam==='invoices'?'invoices':viewParam==='history'?'history':'payments';

  // Summary & Lookups
  const [summary,setSummary]=useState(null);
  const [loadingSummary,setLoadingSummary]=useState(true);
  const [lookups,setLookups]=useState(null);

  // Date range (Overview + Payments)
  const [range,setRange]=useState('all');
  const [customStart,setCustomStart]=useState('');
  const [customEnd,setCustomEnd]=useState('');

  // Payments list state
  const [payments,setPayments]=useState([]);
  const [payTotal,setPayTotal]=useState(0);
  const [payPage,setPayPage]=useState(1);
  const [payPages,setPayPages]=useState(1);
  const [loadingPayments,setLoadingPayments]=useState(true);
  const [paySearch,setPaySearch]=useState('');
  const [payStatus,setPayStatus]=useState('');
  const [payProvider,setPayProvider]=useState('');
  const [payDepartment,setPayDepartment]=useState('');
  const [payMethod,setPayMethod]=useState('');
  const [paySort,setPaySort]=useState('date_desc');

  // Invoices list state
  const [invoices,setInvoices]=useState([]);
  const [invTotal,setInvTotal]=useState(0);
  const [invPage,setInvPage]=useState(1);
  const [invPages,setInvPages]=useState(1);
  const [loadingInvoices,setLoadingInvoices]=useState(false);
  const [invSearch,setInvSearch]=useState('');
  const [invStatus,setInvStatus]=useState('');
  const [invProvider,setInvProvider]=useState('');
  const [invDepartment,setInvDepartment]=useState('');
  const [invSort,setInvSort]=useState('date_desc');

  // History list state
  const [historyItems,setHistoryItems]=useState([]);
  const [histTotal,setHistTotal]=useState(0);
  const [histPage,setHistPage]=useState(1);
  const [histPages,setHistPages]=useState(1);
  const [loadingHistory,setLoadingHistory]=useState(false);
  const [histSearch,setHistSearch]=useState('');
  const [histStatus,setHistStatus]=useState('');
  const [histMethod,setHistMethod]=useState('');
  const [histStart,setHistStart]=useState('');
  const [histEnd,setHistEnd]=useState('');
  const [historyMode,setHistoryMode]=useState('table');

  // Modals
  const [paymentFormOpen,setPaymentFormOpen]=useState(false);
  const [preselectedInvoice,setPreselectedInvoice]=useState(null);
  const [detailPaymentId,setDetailPaymentId]=useState(null);
  const [invoiceFormOpen,setInvoiceFormOpen]=useState(false);
  const [editingInvoice,setEditingInvoice]=useState(null);
  const [previewInvoiceId,setPreviewInvoiceId]=useState(null);

  const [exporting,setExporting]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  const loadLookups=useCallback(async()=>{
    try{
      const r=await api.get('/payments/lookups');
      setLookups(r.data);
    }catch{
      // Non-blocking for read-only users
    }
  },[]);

  const loadSummary=useCallback(async()=>{
    if(range==='custom'&&customStart&&customEnd&&new Date(customEnd)<new Date(customStart)){
      setError('End date cannot be earlier than start date.');
      setLoadingSummary(false);
      return;
    }
    setLoadingSummary(true);
    try{
      const params={range};
      if(range==='custom'){
        if(customStart) params.startDate=customStart;
        if(customEnd) params.endDate=customEnd;
      }
      const r=await api.get('/payments/summary',{params});
      setSummary(r.data);
    }catch(e){
      setError(e.response?.data?.message||'Unable to load payment summary');
    }finally{
      setLoadingSummary(false);
    }
  },[range,customStart,customEnd]);

  const loadPayments=useCallback(async()=>{
    if(range==='custom'&&customStart&&customEnd&&new Date(customEnd)<new Date(customStart)){
      setPayments([]);
      setLoadingPayments(false);
      return;
    }
    setLoadingPayments(true);
    setError('');
    try{
      const params={page:payPage,limit:12,sort:paySort,range};
      if(range==='custom'){
        if(customStart) params.startDate=customStart;
        if(customEnd) params.endDate=customEnd;
      }
      if(paySearch.trim()) params.search=paySearch.trim();
      if(payStatus) params.status=payStatus;
      if(payProvider) params.provider=payProvider;
      if(payDepartment) params.department=payDepartment;
      if(payMethod) params.method=payMethod;

      const r=await api.get('/payments',{params});
      setPayments(r.data.items||[]);
      setPayTotal(Number(r.data.total||0));
      setPayPages(Math.max(1,Number(r.data.pages||1)));
    }catch(e){
      setError(e.response?.data?.message||'Unable to load payments');
    }finally{
      setLoadingPayments(false);
    }
  },[range,customStart,customEnd,payPage,paySort,paySearch,payStatus,payProvider,payDepartment,payMethod]);

  const loadInvoices=useCallback(async()=>{
    setLoadingInvoices(true);
    setError('');
    try{
      const params={page:invPage,limit:12,sort:invSort};
      if(invSearch.trim()) params.search=invSearch.trim();
      if(invStatus) params.status=invStatus;
      if(invProvider) params.provider=invProvider;
      if(invDepartment) params.department=invDepartment;

      const r=await api.get('/payments/invoices',{params});
      setInvoices(r.data.items||[]);
      setInvTotal(Number(r.data.total||0));
      setInvPages(Math.max(1,Number(r.data.pages||1)));
    }catch(e){
      setError(e.response?.data?.message||'Unable to load invoices');
    }finally{
      setLoadingInvoices(false);
    }
  },[invPage,invSort,invSearch,invStatus,invProvider,invDepartment]);

  const loadHistory=useCallback(async()=>{
    if(histStart&&histEnd&&new Date(histEnd)<new Date(histStart)){
      setError('History end date cannot be earlier than start date.');
      setHistoryItems([]);
      setLoadingHistory(false);
      return;
    }
    setLoadingHistory(true);
    setError('');
    try{
      const params={page:histPage,limit:15};
      if(histSearch.trim()) params.search=histSearch.trim();
      if(histStatus) params.status=histStatus;
      if(histMethod) params.method=histMethod;
      if(histStart) params.startDate=histStart;
      if(histEnd) params.endDate=histEnd;

      const r=await api.get('/payments/history',{params});
      setHistoryItems(r.data.items||[]);
      setHistTotal(Number(r.data.total||0));
      setHistPages(Math.max(1,Number(r.data.pages||1)));
    }catch(e){
      setError(e.response?.data?.message||'Unable to load payment history');
    }finally{
      setLoadingHistory(false);
    }
  },[histPage,histSearch,histStatus,histMethod,histStart,histEnd]);

  useEffect(()=>{
    loadLookups();
  },[loadLookups]);

  useEffect(()=>{
    loadSummary();
  },[loadSummary]);

  useEffect(()=>{
    if(activeView==='payments') loadPayments();
    else if(activeView==='invoices') loadInvoices();
    else if(activeView==='history') loadHistory();
  },[activeView,loadPayments,loadInvoices,loadHistory]);

  function switchView(next){
    if(next==='invoices') setSearchParams({view:'invoices'});
    else if(next==='history') setSearchParams({view:'history'});
    else setSearchParams({});
  }

  function refreshAll(msg=''){
    if(msg) setNotice(msg);
    loadSummary();
    loadLookups();
    if(activeView==='payments') loadPayments();
    if(activeView==='invoices') loadInvoices();
    if(activeView==='history') loadHistory();
  }

  async function handleExportCsv(){
    setExporting(true);
    setError('');
    try{
      const params={range,sort:paySort};
      if(range==='custom'){
        if(customStart) params.startDate=customStart;
        if(customEnd) params.endDate=customEnd;
      }
      if(paySearch.trim()) params.search=paySearch.trim();
      if(payStatus) params.status=payStatus;
      if(payProvider) params.provider=payProvider;
      if(payDepartment) params.department=payDepartment;
      if(payMethod) params.method=payMethod;

      const res=await api.get('/payments/export',{params,responseType:'blob'});
      const url=URL.createObjectURL(res.data);
      const a=document.createElement('a');
      a.href=url;
      a.download=`primepro-payments-${new Date().toISOString().slice(0,10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1500);
      setNotice('Payment report exported.');
    }catch(e){
      setError(e.response?.data?.message||'Unable to export payment report');
    }finally{
      setExporting(false);
    }
  }

  function resetPaymentFilters(){
    setPaySearch('');
    setPayStatus('');
    setPayProvider('');
    setPayDepartment('');
    setPayMethod('');
    setPaySort('date_desc');
    setRange('all');
    setCustomStart('');
    setCustomEnd('');
    setPayPage(1);
  }

  function resetInvoiceFilters(){
    setInvSearch('');
    setInvStatus('');
    setInvProvider('');
    setInvDepartment('');
    setInvSort('date_desc');
    setInvPage(1);
  }

  function resetHistoryFilters(){
    setHistSearch('');
    setHistStatus('');
    setHistMethod('');
    setHistStart('');
    setHistEnd('');
    setHistPage(1);
  }

  const kpis=summary?.kpis;
  const kpiCards=useMemo(()=>[
    {
      label:'Total Payments',
      value:kpis?.totalPayments??'—',
      icon:CreditCard,
      tone:'gold',
      sub:'Recorded transactions',
      onClick:()=>{switchView('payments');setPayStatus('');setPayPage(1);}
    },
    {
      label:'Total Paid Amount',
      value:kpis?formatINR(kpis.totalPaidAmount):'—',
      icon:CheckCircle2,
      tone:'green',
      sub:'Confirmed disbursements',
      onClick:()=>{switchView('payments');setPayStatus('Paid');setPayPage(1);}
    },
    {
      label:'Pending Payments',
      value:kpis?.pendingPayments??'—',
      icon:Clock,
      tone:'orange',
      sub:'Pending & processing',
      onClick:()=>{switchView('payments');setPayStatus('Pending');setPayPage(1);}
    },
    {
      label:'Overdue Payments',
      value:kpis?.overduePayments??'—',
      icon:AlertTriangle,
      tone:'red',
      sub:'Past due settlement',
      onClick:()=>{switchView('payments');setPayStatus('Overdue');setPayPage(1);}
    },
    {
      label:'Failed Payments',
      value:kpis?.failedPayments??'—',
      icon:XCircle,
      tone:'blue',
      sub:'Requires retry or review',
      onClick:()=>{switchView('payments');setPayStatus('Failed');setPayPage(1);}
    },
    {
      label:'Outstanding Amount',
      value:kpis?formatINR(kpis.outstandingAmount):'—',
      icon:Wallet,
      tone:'purple',
      sub:'Unsettled balance due',
      onClick:()=>switchView('invoices')
    }
  ],[kpis]);

  const providers=summary?.filters?.providers||lookups?.providers||[];
  const departments=summary?.filters?.departments||[];
  const hasPayFilters=Boolean(paySearch.trim()||payStatus||payProvider||payDepartment||payMethod||range!=='all'||paySort!=='date_desc');
  const hasInvFilters=Boolean(invSearch.trim()||invStatus||invProvider||invDepartment||invSort!=='date_desc');
  const hasHistFilters=Boolean(histSearch.trim()||histStatus||histMethod||histStart||histEnd);

  return (
    <motion.div
      className="payments-page"
      initial={{opacity:0,y:8}}
      animate={{opacity:1,y:0}}
      transition={{duration:0.24,ease:'easeInOut'}}
    >
      <div className="page-title-row payments-header">
        <div>
          <h1>Payment & Billing</h1>
          <p>Manage financial commitments, monitor payments, track invoices, and maintain complete billing visibility.</p>
        </div>

        <div className="payments-header-actions">
          <div className="segmented" role="tablist" aria-label="Payment and billing views">
            <button
              type="button"
              role="tab"
              aria-selected={activeView==='payments'}
              className={activeView==='payments'?'selected':''}
              onClick={()=>switchView('payments')}
            >
              Payments
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView==='invoices'}
              className={activeView==='invoices'?'selected':''}
              onClick={()=>switchView('invoices')}
            >
              Invoices
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView==='history'}
              className={activeView==='history'?'selected':''}
              onClick={()=>switchView('history')}
            >
              Payment History
            </button>
          </div>

          <button
            type="button"
            className="ghost-btn"
            disabled={exporting}
            onClick={handleExportCsv}
          >
            <Download size={15}/> {exporting?'Exporting...':'Export Report'}
          </button>

          {canManage?(
            <>
              <button
                type="button"
                className="ghost-btn"
                onClick={()=>{
                  setEditingInvoice(null);
                  setInvoiceFormOpen(true);
                }}
              >
                <FilePlus2 size={15}/> Generate Invoice
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={()=>{
                  setPreselectedInvoice(null);
                  setPaymentFormOpen(true);
                }}
              >
                <Plus size={16}/> Create Payment
              </button>
            </>
          ):(
            <span className="role-readonly-pill">Read-only access</span>
          )}
        </div>
      </div>

      {notice&&(
        <div className="feedback-banner success" role="status">
          <CheckCircle2 size={16}/>
          <span>{notice}</span>
          <button type="button" className="banner-close" onClick={()=>setNotice('')} aria-label="Dismiss message">
            <X size={14}/>
          </button>
        </div>
      )}

      {error&&(
        <div className="feedback-banner error" role="alert">
          <span>{error}</span>
          <button type="button" className="banner-close" onClick={()=>setError('')} aria-label="Dismiss error">
            <X size={14}/>
          </button>
        </div>
      )}

      {activeView==='payments'&&(
        <>
          <div className="payment-date-controls">
            <div className="range-pills-row" role="group" aria-label="Dashboard date range">
              {DATE_RANGE_FILTERS.map(opt=>(
                <button
                  key={opt.id}
                  type="button"
                  className={`range-pill${range===opt.id?' active':''}`}
                  onClick={()=>{
                    setRange(opt.id);
                    setPayPage(1);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {range==='custom'&&(
              <div className="purchase-date-range-bar">
                <label>
                  <span>From Date</span>
                  <input type="date" value={customStart} onChange={e=>{setCustomStart(e.target.value);setPayPage(1);}}/>
                </label>
                <label>
                  <span>To Date</span>
                  <input type="date" value={customEnd} onChange={e=>{setCustomEnd(e.target.value);setPayPage(1);}}/>
                </label>
              </div>
            )}
          </div>

          <div className="payments-kpi-grid">
            {kpiCards.map((card,i)=>{
              const Icon=card.icon;
              return (
                <motion.button
                  type="button"
                  key={card.label}
                  className={`stat-card payment-kpi ${card.tone}`}
                  onClick={card.onClick}
                  initial={{opacity:0,y:10}}
                  animate={{opacity:1,y:0}}
                  transition={{duration:reduceMotion?0:0.24,delay:reduceMotion?0:i*0.04,ease:'easeInOut'}}
                  whileHover={reduceMotion?undefined:{y:-3,transition:{duration:0.22,ease:'easeOut'}}}
                >
                  <div className="payment-kpi-top">
                    <span className="stat-label">{card.label}</span>
                    <i className="payment-kpi-icon"><Icon size={17}/></i>
                  </div>
                  <strong className="stat-value">
                      {loadingSummary?<span className="skeleton-inline"/>:card.value}
                  </strong>
                  <small className="stat-sub">{card.sub}</small>
                </motion.button>
              );
            })}
          </div>

          <PaymentAnalytics analytics={summary?.analytics} loading={loadingSummary}/>

          <section className="panel list-panel">
            <div className="panel-heading">
              <h2>
                Financial Transactions
                <small> ({payTotal} matching record{payTotal===1?'':'s'})</small>
              </h2>
            </div>

            <div className="list-toolbar purchases-toolbar">
              <div className="search compact">
                <Search size={16}/>
                <input
                  value={paySearch}
                  onChange={e=>{setPaySearch(e.target.value);setPayPage(1);}}
                  placeholder="Search payment ID, invoice #, provider, reference..."
                  aria-label="Search payments"
                />
              </div>

              <div className="filter-controls">
                <select className="filter-select" value={payStatus} onChange={e=>{setPayStatus(e.target.value);setPayPage(1);}} aria-label="Filter by payment status">
                  <option value="">All Statuses</option>
                  {PAYMENT_STATUSES.map(s=><option key={s} value={s}>{s}</option>)}
                </select>

                <select className="filter-select" value={payProvider} onChange={e=>{setPayProvider(e.target.value);setPayPage(1);}} aria-label="Filter by provider">
                  <option value="">All Providers</option>
                  {providers.map(p=><option key={p} value={p}>{p}</option>)}
                </select>

                <select className="filter-select" value={payDepartment} onChange={e=>{setPayDepartment(e.target.value);setPayPage(1);}} aria-label="Filter by department">
                  <option value="">All Departments</option>
                  {departments.map(d=><option key={d} value={d}>{d}</option>)}
                </select>

                <select className="filter-select" value={payMethod} onChange={e=>{setPayMethod(e.target.value);setPayPage(1);}} aria-label="Filter by payment method">
                  <option value="">All Methods</option>
                  {PAYMENT_METHODS.map(m=><option key={m} value={m}>{m}</option>)}
                </select>

                <select className="filter-select" value={paySort} onChange={e=>{setPaySort(e.target.value);setPayPage(1);}} aria-label="Sort payments">
                  {SORT_OPTIONS.map(opt=><option key={opt.value} value={opt.value}>{opt.label}</option>)}
                </select>

                {hasPayFilters&&(
                  <button type="button" className="ghost-btn compact" onClick={resetPaymentFilters}>
                    <RotateCcw size={13}/> Clear
                  </button>
                )}
              </div>
            </div>

            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Payment ID</th>
                    <th>Invoice Number</th>
                    <th>Related Service / Purchase</th>
                    <th>Provider</th>
                    <th>Department</th>
                    <th>Payment Date</th>
                    <th>Due Date</th>
                    <th>Method</th>
                    <th>Payment Amount</th>
                    <th>Amount Paid</th>
                    <th>Outstanding</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingPayments?(
                    <tr>
                      <td colSpan="13" className="empty-row">Loading financial transactions...</td>
                    </tr>
                  ):payments.length?(
                    payments.map(item=>{
                      const overdue=isRecordOverdue(item);
                      const related=item.relatedServiceName||item.relatedPurchaseCode||'Standalone';
                      return (
                        <tr key={item._id} className="clickable-row" onClick={()=>setDetailPaymentId(item._id)}>
                          <td>
                            <div className="request-id-stack">
                              <span className="request-id-pill">{item.paymentId}</span>
                              {overdue&&item.status!=='Overdue'&&<span className="overdue-tag">Overdue</span>}
                            </div>
                          </td>
                          <td>
                            {item.invoice?(
                              <button
                                type="button"
                                className="link-action-btn"
                                onClick={e=>{e.stopPropagation();setPreviewInvoiceId(item.invoice);}}
                              >
                                {item.invoiceNumber||'View Invoice'}
                              </button>
                            ):'—'}
                          </td>
                          <td><span className="truncate-cell" title={related}>{related}</span></td>
                          <td><b>{item.provider}</b></td>
                          <td>{item.department}</td>
                          <td>{formatShortDate(item.paymentDate)}</td>
                          <td>{formatShortDate(item.dueDate)}</td>
                          <td>{item.paymentMethod}</td>
                          <td className="amount-cell">{formatINR(item.paymentAmount)}</td>
                          <td className="amount-cell success-text">{formatINR(item.amountPaid)}</td>
                          <td className={`amount-cell ${Number(item.outstandingBalance)>0?'gold-text':''}`}>
                            {formatINR(item.outstandingBalance)}
                          </td>
                          <td>
                            <span className={`status ${getPaymentBadgeClass(item.status)}`}>{item.status}</span>
                          </td>
                          <td onClick={e=>e.stopPropagation()}>
                            <div className="table-actions">
                              <button
                                type="button"
                                className="action-btn"
                                title="View payment details"
                                aria-label={`View ${item.paymentId}`}
                                onClick={()=>setDetailPaymentId(item._id)}
                              >
                                <Eye size={14}/>
                              </button>
                              {item.invoice&&(
                                <button
                                  type="button"
                                  className="action-btn"
                                  title="Preview invoice"
                                  aria-label={`Invoice for ${item.paymentId}`}
                                  onClick={()=>setPreviewInvoiceId(item.invoice)}
                                >
                                  <FileText size={14}/>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ):(
                    <tr>
                      <td colSpan="13" className="empty-row">
                        {hasPayFilters
                          ?'No payment records match your search or selected filters.'
                          :'No payment records yet. Create a payment or generate an invoice to start tracking financial operations.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {payPages>1&&(
              <div className="pagination-bar">
                <span>Page {payPage} of {payPages} ({payTotal} total)</span>
                <div className="pagination-actions">
                  <button type="button" className="ghost-btn compact" disabled={payPage<=1||loadingPayments} onClick={()=>setPayPage(p=>Math.max(1,p-1))}>
                    <ChevronLeft size={14}/> Previous
                  </button>
                  <button type="button" className="ghost-btn compact" disabled={payPage>=payPages||loadingPayments} onClick={()=>setPayPage(p=>Math.min(payPages,p+1))}>
                    Next <ChevronRight size={14}/>
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {activeView==='invoices'&&(
        <section className="panel list-panel">
          <div className="panel-heading">
            <h2>
              Invoice Management
              <small> ({invTotal} invoice{invTotal===1?'':'s'})</small>
            </h2>
          </div>

          <div className="list-toolbar purchases-toolbar">
            <div className="search compact">
              <Search size={16}/>
              <input
                value={invSearch}
                onChange={e=>{setInvSearch(e.target.value);setInvPage(1);}}
                placeholder="Search invoice #, provider, service, purchase..."
                aria-label="Search invoices"
              />
            </div>

            <div className="filter-controls">
              <select className="filter-select" value={invStatus} onChange={e=>{setInvStatus(e.target.value);setInvPage(1);}} aria-label="Filter invoices by status">
                <option value="">All Statuses</option>
                {INVOICE_STATUSES.map(s=><option key={s} value={s}>{s}</option>)}
              </select>

              <select className="filter-select" value={invProvider} onChange={e=>{setInvProvider(e.target.value);setInvPage(1);}} aria-label="Filter invoices by provider">
                <option value="">All Providers</option>
                {providers.map(p=><option key={p} value={p}>{p}</option>)}
              </select>

              <select className="filter-select" value={invDepartment} onChange={e=>{setInvDepartment(e.target.value);setInvPage(1);}} aria-label="Filter invoices by department">
                <option value="">All Departments</option>
                {departments.map(d=><option key={d} value={d}>{d}</option>)}
              </select>

              <select className="filter-select" value={invSort} onChange={e=>{setInvSort(e.target.value);setInvPage(1);}} aria-label="Sort invoices">
                {SORT_OPTIONS.map(opt=><option key={opt.value} value={opt.value}>{opt.label}</option>)}
              </select>

              {hasInvFilters&&(
                <button type="button" className="ghost-btn compact" onClick={resetInvoiceFilters}>
                  <RotateCcw size={13}/> Clear
                </button>
              )}
            </div>
          </div>

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Invoice Number</th>
                  <th>Provider</th>
                  <th>Department</th>
                  <th>Related Service / Purchase</th>
                  <th>Invoice Date</th>
                  <th>Due Date</th>
                  <th>Invoice Amount</th>
                  <th>Amount Paid</th>
                  <th>Outstanding</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loadingInvoices?(
                  <tr>
                    <td colSpan="11" className="empty-row">Loading invoices...</td>
                  </tr>
                ):invoices.length?(
                  invoices.map(inv=>{
                    const related=inv.relatedServiceName||inv.relatedPurchaseCode||'Direct Billing';
                    const canEditInv=canManage&&!['Paid','Cancelled'].includes(inv.status);
                    const canPayInv=canManage&&inv.status!=='Cancelled'&&Number(inv.outstandingBalance||0)>0;
                    return (
                      <tr key={inv._id} className="clickable-row" onClick={()=>setPreviewInvoiceId(inv._id)}>
                        <td><span className="request-id-pill">{inv.invoiceNumber}</span></td>
                        <td><b>{inv.provider}</b></td>
                        <td>{inv.department}</td>
                        <td><span className="truncate-cell" title={related}>{related}</span></td>
                        <td>{formatShortDate(inv.invoiceDate)}</td>
                        <td>{formatShortDate(inv.dueDate)}</td>
                        <td className="amount-cell">{formatINR(inv.totalAmount)}</td>
                        <td className="amount-cell success-text">{formatINR(inv.amountPaid)}</td>
                        <td className={`amount-cell ${Number(inv.outstandingBalance)>0?'gold-text':''}`}>
                          {formatINR(inv.outstandingBalance)}
                        </td>
                        <td><span className={`status ${getPaymentBadgeClass(inv.status)}`}>{inv.status}</span></td>
                        <td onClick={e=>e.stopPropagation()}>
                          <div className="table-actions">
                            <button type="button" className="action-btn" title="View invoice" aria-label={`View ${inv.invoiceNumber}`} onClick={()=>setPreviewInvoiceId(inv._id)}>
                              <Eye size={14}/>
                            </button>
                            <button type="button" className="action-btn" title="Download PDF" aria-label={`Download ${inv.invoiceNumber}`} onClick={()=>downloadInvoicePdf(inv)}>
                              <Download size={14}/>
                            </button>
                            {canPayInv&&(
                              <button
                                type="button"
                                className="action-btn"
                                title="Record payment for invoice"
                                aria-label={`Pay ${inv.invoiceNumber}`}
                                onClick={()=>{
                                  setPreselectedInvoice(inv);
                                  setPaymentFormOpen(true);
                                }}
                              >
                                <PlusCircle size={14}/>
                              </button>
                            )}
                            {canEditInv&&(
                              <button
                                type="button"
                                className="action-btn"
                                title="Edit invoice"
                                aria-label={`Edit ${inv.invoiceNumber}`}
                                onClick={()=>{
                                  setEditingInvoice(inv);
                                  setInvoiceFormOpen(true);
                                }}
                              >
                                <Pencil size={14}/>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ):(
                  <tr>
                    <td colSpan="11" className="empty-row">
                      {hasInvFilters
                        ?'No invoices match your search or filters.'
                        :'No invoices generated yet. Click "Generate Invoice" to create your first billing document.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {invPages>1&&(
            <div className="pagination-bar">
              <span>Page {invPage} of {invPages} ({invTotal} total)</span>
              <div className="pagination-actions">
                <button type="button" className="ghost-btn compact" disabled={invPage<=1||loadingInvoices} onClick={()=>setInvPage(p=>Math.max(1,p-1))}>
                  <ChevronLeft size={14}/> Previous
                </button>
                <button type="button" className="ghost-btn compact" disabled={invPage>=invPages||loadingInvoices} onClick={()=>setInvPage(p=>Math.min(invPages,p+1))}>
                  Next <ChevronRight size={14}/>
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {activeView==='history'&&(
        <section className="panel list-panel">
          <div className="panel-heading">
            <h2>
              Payment History
              <small> ({histTotal} immutable transaction{histTotal===1?'':'s'})</small>
            </h2>

            <div className="segmented" role="tablist" aria-label="History presentation mode">
              <button type="button" role="tab" aria-selected={historyMode==='table'} className={historyMode==='table'?'selected':''} onClick={()=>setHistoryMode('table')}>
                <List size={13}/> Table
              </button>
              <button type="button" role="tab" aria-selected={historyMode==='timeline'} className={historyMode==='timeline'?'selected':''} onClick={()=>setHistoryMode('timeline')}>
                <GitCommitHorizontal size={13}/> Timeline
              </button>
            </div>
          </div>

          <div className="list-toolbar purchases-toolbar">
            <div className="search compact">
              <Search size={16}/>
              <input
                value={histSearch}
                onChange={e=>{setHistSearch(e.target.value);setHistPage(1);}}
                placeholder="Search transaction ID, payment ID, invoice #, reference..."
                aria-label="Search payment history"
              />
            </div>

            <div className="filter-controls">
              <select className="filter-select" value={histStatus} onChange={e=>{setHistStatus(e.target.value);setHistPage(1);}} aria-label="Filter history by status">
                <option value="">All Statuses</option>
                {PAYMENT_STATUSES.map(s=><option key={s} value={s}>{s}</option>)}
              </select>

              <select className="filter-select" value={histMethod} onChange={e=>{setHistMethod(e.target.value);setHistPage(1);}} aria-label="Filter history by method">
                <option value="">All Methods</option>
                {PAYMENT_METHODS.map(m=><option key={m} value={m}>{m}</option>)}
              </select>

              {hasHistFilters&&(
                <button type="button" className="ghost-btn compact" onClick={resetHistoryFilters}>
                  <RotateCcw size={13}/> Clear
                </button>
              )}
            </div>
          </div>

          <div className="purchase-date-range-bar">
            <label>
              <span>Transaction Date From</span>
              <input type="date" value={histStart} onChange={e=>{setHistStart(e.target.value);setHistPage(1);}}/>
            </label>
            <label>
              <span>Transaction Date To</span>
              <input type="date" value={histEnd} onChange={e=>{setHistEnd(e.target.value);setHistPage(1);}}/>
            </label>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={historyMode}
              initial={{opacity:0,y:6}}
              animate={{opacity:1,y:0}}
              exit={{opacity:0,y:-4}}
              transition={{duration:0.16,ease:'easeInOut'}}
            >
              {historyMode==='table'?(
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Transaction ID</th>
                        <th>Payment ID</th>
                        <th>Invoice Number</th>
                        <th>Related Service / Purchase</th>
                        <th>Payment Amount</th>
                        <th>Method</th>
                        <th>Reference</th>
                        <th>Payment Date</th>
                        <th>Status</th>
                        <th>Recorded By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loadingHistory?(
                        <tr>
                          <td colSpan="10" className="empty-row">Loading payment history...</td>
                        </tr>
                      ):historyItems.length?(
                        historyItems.map(tx=>(
                          <tr key={tx._id} className="clickable-row" onClick={()=>setDetailPaymentId(tx.payment)}>
                            <td><span className="request-id-pill">{tx.transactionId}</span></td>
                            <td><b>{tx.paymentId}</b></td>
                            <td>{tx.invoiceNumber||'—'}</td>
                            <td><span className="truncate-cell" title={tx.relatedLabel||tx.provider}>{tx.relatedLabel||tx.provider||'—'}</span></td>
                            <td className="amount-cell">{formatINR(tx.amount)}</td>
                            <td>{tx.paymentMethod}</td>
                            <td>{tx.transactionReference||'—'}</td>
                            <td>{formatDateTime(tx.transactionDate)}</td>
                            <td><span className={`status ${getPaymentBadgeClass(tx.status)}`}>{tx.status}</span></td>
                            <td>{tx.recordedByName}</td>
                          </tr>
                        ))
                      ):(
                        <tr>
                          <td colSpan="10" className="empty-row">
                            {hasHistFilters
                              ?'No transactions match your search or filters.'
                              :'No payment transactions recorded yet.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ):(
                <div className="history-timeline ledger-timeline">
                  {loadingHistory?(
                    <div className="empty-chart">Loading transaction timeline...</div>
                  ):historyItems.length?(
                    historyItems.map(tx=>(
                      <button
                        type="button"
                        className="timeline-card-btn"
                        key={tx._id}
                        onClick={()=>setDetailPaymentId(tx.payment)}
                      >
                        <div className="history-dot"/>
                        <div className="history-content">
                          <div className="history-row-top">
                            <div className="tx-title-row">
                              <span className="request-id-pill">{tx.transactionId}</span>
                              <b>{tx.actionType}</b>
                              <span className={`status ${getPaymentBadgeClass(tx.status)}`}>{tx.status}</span>
                            </div>
                            <span>{formatDateTime(tx.transactionDate)}</span>
                          </div>
                          <small>
                            {tx.paymentId}
                            {tx.invoiceNumber?` • ${tx.invoiceNumber}`:''}
                            {` • ${tx.relatedLabel||tx.provider}`}
                            {` • ${formatINR(tx.amount)} (${tx.paymentMethod})`}
                            {tx.transactionReference?` • Ref: ${tx.transactionReference}`:''}
                            {` • By ${tx.recordedByName}`}
                          </small>
                          {tx.notes&&<p>{tx.notes}</p>}
                        </div>
                      </button>
                    ))
                  ):(
                    <div className="empty-chart">No transaction timeline entries yet.</div>
                  )}
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          {histPages>1&&(
            <div className="pagination-bar">
              <span>Page {histPage} of {histPages} ({histTotal} total)</span>
              <div className="pagination-actions">
                <button type="button" className="ghost-btn compact" disabled={histPage<=1||loadingHistory} onClick={()=>setHistPage(p=>Math.max(1,p-1))}>
                  <ChevronLeft size={14}/> Previous
                </button>
                <button type="button" className="ghost-btn compact" disabled={histPage>=histPages||loadingHistory} onClick={()=>setHistPage(p=>Math.min(histPages,p+1))}>
                  Next <ChevronRight size={14}/>
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <PaymentFormModal
        open={paymentFormOpen}
        lookups={lookups}
        preselectedInvoice={preselectedInvoice}
        onClose={()=>{
          setPaymentFormOpen(false);
          setPreselectedInvoice(null);
        }}
        onSaved={saved=>refreshAll(`Payment ${saved.paymentId} created as ${saved.status}.`)}
      />

      <PaymentDetailModal
        paymentId={detailPaymentId}
        user={user}
        onClose={()=>setDetailPaymentId(null)}
        onUpdated={msg=>refreshAll(msg)}
        onOpenInvoice={invId=>setPreviewInvoiceId(invId)}
      />

      <InvoiceFormModal
        open={invoiceFormOpen}
        editingInvoice={editingInvoice}
        lookups={lookups}
        onClose={()=>{
          setInvoiceFormOpen(false);
          setEditingInvoice(null);
        }}
        onSaved={(saved,wasEdit)=>refreshAll(wasEdit?`Updated invoice ${saved.invoiceNumber}.`:`Generated invoice ${saved.invoiceNumber}.`)}
      />

      <InvoicePreviewModal
        invoiceId={previewInvoiceId}
        user={user}
        onClose={()=>setPreviewInvoiceId(null)}
        onEditInvoice={inv=>{
          setEditingInvoice(inv);
          setInvoiceFormOpen(true);
        }}
        onRecordPayment={inv=>{
          setPreselectedInvoice(inv);
          setPaymentFormOpen(true);
        }}
        onViewHistory={invoiceNumber=>{
          setHistSearch(invoiceNumber||'');
          setHistPage(1);
          switchView('history');
        }}
      />
    </motion.div>
  );
}
