import {useCallback,useEffect,useMemo,useState} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {motion,useReducedMotion} from 'framer-motion';
import {
  ShoppingCart,
  Clock,
  CheckCircle2,
  XCircle,
  Wallet,
  PackageCheck,
  Plus,
  Search,
  RotateCcw,
  Eye,
  Pencil,
  Ban,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  X
} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import api from '../services/api';
import PurchaseFormModal from '../components/purchases/PurchaseFormModal';
import PurchaseDetailModal from '../components/purchases/PurchaseDetailModal';
import {
  formatINR,
  formatShortDate,
  getPriorityBadgeClass,
  getStatusBadgeClass,
  PURCHASE_PRIORITIES,
  PURCHASE_STATUSES
} from '../components/purchases/purchaseHelpers';
import '../styles/purchases.css';
import '../styles/module-search.css';

const SORT_OPTIONS=[
  {value:'date_desc',label:'Request Date (Newest)'},
  {value:'date_asc',label:'Request Date (Oldest)'},
  {value:'amount_desc',label:'Amount (High to Low)'},
  {value:'amount_asc',label:'Amount (Low to High)'}
];

export default function Purchases(){
  const {user}=useAuth();
  const reduceMotion=useReducedMotion();
  const [searchParams,setSearchParams]=useSearchParams();
  const isViewer=user?.role==='MD / Executive Viewer';
  const canCreate=!isViewer;
  const userId=user?.id||user?._id;

  const view=searchParams.get('view')==='orders'?'orders':'requests';

  const [summary,setSummary]=useState(null);
  const [items,setItems]=useState([]);
  const [total,setTotal]=useState(0);
  const [page,setPage]=useState(1);
  const [pages,setPages]=useState(1);
  const [loading,setLoading]=useState(true);

  const [search,setSearch]=useState('');
  const [departmentFilter,setDepartmentFilter]=useState('');
  const [statusFilter,setStatusFilter]=useState('');
  const [priorityFilter,setPriorityFilter]=useState('');
  const [startDate,setStartDate]=useState('');
  const [endDate,setEndDate]=useState('');
  const [sort,setSort]=useState('date_desc');

  const [formOpen,setFormOpen]=useState(false);
  const [editingItem,setEditingItem]=useState(null);
  const [detailId,setDetailId]=useState(null);
  const [confirmCancelId,setConfirmCancelId]=useState(null);
  const [cancellingId,setCancellingId]=useState(null);

  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  const loadSummary=useCallback(async()=>{
    try{
      const r=await api.get('/purchases/summary');
      setSummary(r.data);
    }catch(e){
      setError(e.response?.data?.message||'Unable to load purchase summary');
    }
  },[]);

  const loadPurchases=useCallback(async()=>{
    if(startDate&&endDate&&new Date(endDate)<new Date(startDate)){
      setError('End date cannot be earlier than start date.');
      setItems([]);
      setTotal(0);
      setPages(1);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try{
      const params={page,limit:12,sort};
      if(view==='orders') params.view='orders';
      if(search.trim()) params.search=search.trim();
      if(departmentFilter) params.department=departmentFilter;
      if(statusFilter&&view!=='orders') params.status=statusFilter;
      if(priorityFilter) params.priority=priorityFilter;
      if(startDate) params.startDate=startDate;
      if(endDate) params.endDate=endDate;

      const r=await api.get('/purchases',{params});
      setItems(r.data.items||[]);
      setTotal(Number(r.data.total||0));
      setPages(Math.max(1,Number(r.data.pages||1)));
    }catch(e){
      setError(e.response?.data?.message||'Unable to load purchase requests');
    }finally{
      setLoading(false);
    }
  },[page,sort,view,search,departmentFilter,statusFilter,priorityFilter,startDate,endDate]);

  useEffect(()=>{
    loadSummary();
  },[loadSummary]);

  useEffect(()=>{
    loadPurchases();
  },[loadPurchases]);

  function switchView(nextView){
    setPage(1);
    setStatusFilter('');
    if(nextView==='orders') setSearchParams({view:'orders'});
    else setSearchParams({});
  }

  function resetFilters(){
    setSearch('');
    setDepartmentFilter('');
    setStatusFilter('');
    setPriorityFilter('');
    setStartDate('');
    setEndDate('');
    setSort('date_desc');
    setPage(1);
  }

  function handleSaved(saved,submitted){
    loadSummary();
    loadPurchases();
    setNotice(
      submitted
        ?`Purchase request ${saved.requestId} submitted for approval.`
        :`Purchase request ${saved.requestId} saved as Draft.`
    );
  }

  function handleDetailUpdated(){
    loadSummary();
    loadPurchases();
  }

  async function handleCancelRequest(item){
    setCancellingId(item._id);
    setError('');
    try{
      await api.post(`/purchases/${item._id}/cancel`,{comments:'Cancelled from Purchase Management'});
      setConfirmCancelId(null);
      setNotice(`Cancelled purchase request ${item.requestId}.`);
      loadSummary();
      loadPurchases();
    }catch(e){
      setError(e.response?.data?.message||'Unable to cancel purchase request');
    }finally{
      setCancellingId(null);
    }
  }

  const kpiCards=useMemo(()=>[
    {
      label:'Total Purchase Requests',
      value:summary?.totalPurchaseRequests??'—',
      icon:ShoppingCart,
      tone:'gold',
      sub:'All recorded requests',
      onClick:()=>{
        switchView('requests');
        setStatusFilter('');
      }
    },
    {
      label:'Pending Approval',
      value:summary?.pendingApproval??'—',
      icon:Clock,
      tone:'orange',
      sub:'Awaiting reviewer action',
      onClick:()=>{
        switchView('requests');
        setStatusFilter('Pending Approval');
      }
    },
    {
      label:'Approved Requests',
      value:summary?.approvedRequests??'—',
      icon:CheckCircle2,
      tone:'green',
      sub:'Ready for fulfillment',
      onClick:()=>{
        switchView('requests');
        setStatusFilter('Approved');
      }
    },
    {
      label:'Rejected Requests',
      value:summary?.rejectedRequests??'—',
      icon:XCircle,
      tone:'red',
      sub:'Declined requests',
      onClick:()=>{
        switchView('requests');
        setStatusFilter('Rejected');
      }
    },
    {
      label:'Total Purchase Value',
      value:summary?formatINR(summary.totalPurchaseValue):'—',
      icon:Wallet,
      tone:'purple',
      sub:'Excludes rejected & cancelled',
      onClick:()=>switchView('orders')
    },
    {
      label:'Completed Purchases',
      value:summary?.completedPurchases??'—',
      icon:PackageCheck,
      tone:'blue',
      sub:'Fulfilled orders',
      onClick:()=>{
        switchView('requests');
        setStatusFilter('Completed');
      }
    }
  ],[summary]);

  const departments=summary?.filters?.departments||[];
  const hasFilters=Boolean(
    search.trim()||
    departmentFilter||
    statusFilter||
    priorityFilter||
    startDate||
    endDate||
    sort!=='date_desc'
  );

  return (
    <motion.div
      className="purchases-page"
      initial={{opacity:0,y:8}}
      animate={{opacity:1,y:0}}
      transition={{duration:0.24,ease:'easeInOut'}}
    >
      <div className="page-title-row purchases-header">
        <div>
          <h1>Purchase Management</h1>
          <p>Create, track, and manage purchase requests, vendor quotes, and approved procurement orders.</p>
        </div>

        <div className="purchases-header-actions">
          <div className="segmented" role="tablist" aria-label="Purchase view switcher">
            <button
              type="button"
              role="tab"
              aria-selected={view==='requests'}
              className={view==='requests'?'selected':''}
              onClick={()=>switchView('requests')}
            >
              Purchase Requests
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view==='orders'}
              className={view==='orders'?'selected':''}
              onClick={()=>switchView('orders')}
            >
              Purchase Orders
            </button>
          </div>

          <Link to="/dashboard/approvals" className="ghost-btn">
            <ShieldCheck size={16}/> Approvals
          </Link>

          {canCreate?(
            <button
              type="button"
              className="primary-btn"
              onClick={()=>{
                setEditingItem(null);
                setFormOpen(true);
              }}
            >
              <Plus size={16}/> New Purchase Request
            </button>
          ):(
            <span className="role-readonly-pill">Read-only access</span>
          )}
        </div>
      </div>

      <div className="purchases-kpi-grid">
        {kpiCards.map((card,i)=>{
          const Icon=card.icon;
          return (
            <motion.button
              type="button"
              key={card.label}
              className={`stat-card purchase-kpi ${card.tone}`}
              onClick={card.onClick}
              initial={{opacity:0,y:10}}
              animate={{opacity:1,y:0}}
              transition={{duration:reduceMotion?0:0.24,delay:reduceMotion?0:i*0.04,ease:'easeInOut'}}
              whileHover={reduceMotion?undefined:{y:-3,transition:{duration:0.22,ease:'easeOut'}}}
            >
              <div className="purchase-kpi-top">
                <span className="stat-label">{card.label}</span>
                <i className="purchase-kpi-icon"><Icon size={17}/></i>
              </div>
              <strong className="stat-value">{card.value}</strong>
              <small className="stat-sub">{card.sub}</small>
            </motion.button>
          );
        })}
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

      <section className="panel list-panel">
        <div className="panel-heading">
          <h2>
            {view==='orders'?'Approved Purchase Orders':'Purchase Requests'}
            <small> ({total} matching record{total===1?'':'s'})</small>
          </h2>
        </div>

        <div className="list-toolbar purchases-toolbar">
          <div className="search compact">
            <Search size={16}/>
            <input
              value={search}
              onChange={e=>{
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search request ID, title, requester, vendor..."
              aria-label="Search purchase requests"
            />
          </div>

          <div className="filter-controls">
            <select
              className="filter-select"
              value={departmentFilter}
              onChange={e=>{
                setDepartmentFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by department"
            >
              <option value="">All Departments</option>
              {departments.map(d=><option key={d} value={d}>{d}</option>)}
            </select>

            {view!=='orders'&&(
              <select
                className="filter-select"
                value={statusFilter}
                onChange={e=>{
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by approval status"
              >
                <option value="">All Statuses</option>
                {PURCHASE_STATUSES.map(s=><option key={s} value={s}>{s}</option>)}
              </select>
            )}

            <select
              className="filter-select"
              value={priorityFilter}
              onChange={e=>{
                setPriorityFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by priority"
            >
              <option value="">All Priorities</option>
              {PURCHASE_PRIORITIES.map(p=><option key={p} value={p}>{p}</option>)}
            </select>

            <select
              className="filter-select"
              value={sort}
              onChange={e=>{
                setSort(e.target.value);
                setPage(1);
              }}
              aria-label="Sort purchase requests"
            >
              {SORT_OPTIONS.map(opt=><option key={opt.value} value={opt.value}>{opt.label}</option>)}
            </select>

            {hasFilters&&(
              <button type="button" className="ghost-btn compact" onClick={resetFilters}>
                <RotateCcw size={13}/> Reset
              </button>
            )}
          </div>
        </div>

        <div className="purchase-date-range-bar">
          <label>
            <span>Request Date From</span>
            <input
              type="date"
              value={startDate}
              onChange={e=>{
                setStartDate(e.target.value);
                setPage(1);
              }}
              aria-label="Request date from"
            />
          </label>
          <label>
            <span>Request Date To</span>
            <input
              type="date"
              value={endDate}
              onChange={e=>{
                setEndDate(e.target.value);
                setPage(1);
              }}
              aria-label="Request date to"
            />
          </label>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Request ID</th>
                <th>Purchase Title</th>
                <th>Requested By</th>
                <th>Department</th>
                <th>Provider / Vendor</th>
                <th>Category</th>
                <th>Request Date</th>
                <th>Expected Date</th>
                <th>Estimated Amount</th>
                <th>Priority</th>
                <th>Approval Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading?(
                <tr>
                  <td colSpan="12" className="empty-row">Loading purchase requests...</td>
                </tr>
              ):items.length?(
                items.map(item=>{
                  const isOwner=String(item.requestedBy?._id||item.requestedBy)===String(userId);
                  const canEdit=(isOwner||user?.role==='Super Admin')&&['Draft','Changes Requested'].includes(item.status);
                  const canCancel=(isOwner||user?.role==='Super Admin')&&['Draft','Submitted','Pending Approval','Changes Requested'].includes(item.status);

                  return (
                    <tr
                      key={item._id}
                      className="clickable-row"
                      onClick={()=>setDetailId(item._id)}
                    >
                      <td>
                        <span className="request-id-pill">{item.requestId}</span>
                      </td>
                      <td>
                        <div className="service-cell">
                          <div>
                            <b>{item.title}</b>
                            <small>{item.itemName} × {item.quantity}</small>
                          </div>
                        </div>
                      </td>
                      <td>{item.requestedByName||item.requestedBy?.name||'—'}</td>
                      <td>{item.department}</td>
                      <td>{item.provider}</td>
                      <td>{item.category}</td>
                      <td>{formatShortDate(item.requestDate)}</td>
                      <td>{formatShortDate(item.expectedPurchaseDate)}</td>
                      <td className="amount-cell">{formatINR(item.estimatedAmount)}</td>
                      <td>
                        <span className={`status ${getPriorityBadgeClass(item.priority)}`}>{item.priority}</span>
                      </td>
                      <td>
                        <span className={`status ${getStatusBadgeClass(item.status)}`}>{item.status}</span>
                      </td>
                      <td onClick={e=>e.stopPropagation()}>
                        <div className="table-actions">
                          <button
                            type="button"
                            className="action-btn"
                            title="View purchase details"
                            aria-label={`View ${item.requestId}`}
                            onClick={()=>setDetailId(item._id)}
                          >
                            <Eye size={14}/>
                          </button>

                          {canEdit&&(
                            <button
                              type="button"
                              className="action-btn"
                              title="Edit request"
                              aria-label={`Edit ${item.requestId}`}
                              onClick={()=>{
                                setEditingItem(item);
                                setFormOpen(true);
                              }}
                            >
                              <Pencil size={14}/>
                            </button>
                          )}

                          {canCancel&&(
                            confirmCancelId===item._id?(
                              <div className="confirm-delete-group">
                                <button
                                  type="button"
                                  className="action-btn confirm"
                                  disabled={cancellingId===item._id}
                                  onClick={()=>handleCancelRequest(item)}
                                >
                                  {cancellingId===item._id?'...':'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  className="action-btn"
                                  disabled={cancellingId===item._id}
                                  onClick={()=>setConfirmCancelId(null)}
                                >
                                  Keep
                                </button>
                              </div>
                            ):(
                              <button
                                type="button"
                                className="action-btn danger"
                                title="Cancel request"
                                aria-label={`Cancel ${item.requestId}`}
                                onClick={()=>setConfirmCancelId(item._id)}
                              >
                                <Ban size={14}/>
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ):(
                <tr>
                  <td colSpan="12" className="empty-row">
                    {hasFilters
                      ?'No purchase requests match your search or selected filters.'
                      :'No purchase requests yet. Create a new purchase request to start the approval workflow.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {pages>1&&(
          <div className="pagination-bar">
            <span>Page {page} of {pages} ({total} total)</span>
            <div className="pagination-actions">
              <button
                type="button"
                className="ghost-btn compact"
                disabled={page<=1||loading}
                onClick={()=>setPage(p=>Math.max(1,p-1))}
              >
                <ChevronLeft size={14}/> Previous
              </button>
              <button
                type="button"
                className="ghost-btn compact"
                disabled={page>=pages||loading}
                onClick={()=>setPage(p=>Math.min(pages,p+1))}
              >
                Next <ChevronRight size={14}/>
              </button>
            </div>
          </div>
        )}
      </section>

      <PurchaseFormModal
        open={formOpen}
        editingItem={editingItem}
        user={user}
        onClose={()=>{
          setFormOpen(false);
          setEditingItem(null);
        }}
        onSaved={handleSaved}
      />

      <PurchaseDetailModal
        requestIdOrId={detailId}
        user={user}
        onClose={()=>setDetailId(null)}
        onUpdated={handleDetailUpdated}
        onEditDraft={reqItem=>{
          setEditingItem(reqItem);
          setFormOpen(true);
        }}
      />
    </motion.div>
  );
}
