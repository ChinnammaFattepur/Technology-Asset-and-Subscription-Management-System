import {useCallback,useEffect,useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {motion,useReducedMotion} from 'framer-motion';
import {
  Clock,
  UserCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Search,
  RotateCcw,
  SlidersHorizontal,
  Eye,
  ChevronLeft,
  ChevronRight,
  ShoppingCart,
  X,
  Save
} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import api from '../services/api';
import PurchaseDetailModal from '../components/purchases/PurchaseDetailModal';
import PurchaseFormModal from '../components/purchases/PurchaseFormModal';
import {
  formatINR,
  formatShortDate,
  getPriorityBadgeClass,
  getStatusBadgeClass,
  PURCHASE_PRIORITIES
} from '../components/purchases/purchaseHelpers';
import '../styles/purchases.css';
import '../styles/module-search.css';

const FILTER_TABS=[
  {id:'my_approvals',label:'My Approvals'},
  {id:'pending',label:'Pending'},
  {id:'approved',label:'Approved'},
  {id:'rejected',label:'Rejected'},
  {id:'changes_requested',label:'Returned for Changes'},
  {id:'overdue',label:'Overdue'},
  {id:'all',label:'All Requests'}
];

export default function Approvals(){
  const reduceMotion=useReducedMotion();
  const {user}=useAuth();
  const isApprover=['Manager','Super Admin'].includes(user?.role);
  const isSuperAdmin=user?.role==='Super Admin';

  const [summary,setSummary]=useState(null);
  const [items,setItems]=useState([]);
  const [total,setTotal]=useState(0);
  const [page,setPage]=useState(1);
  const [pages,setPages]=useState(1);
  const [loading,setLoading]=useState(true);

  const [activeFilter,setActiveFilter]=useState(()=>isApprover?'my_approvals':'pending');
  const [search,setSearch]=useState('');
  const [departmentFilter,setDepartmentFilter]=useState('');
  const [priorityFilter,setPriorityFilter]=useState('');

  const [detailId,setDetailId]=useState(null);
  const [editingItem,setEditingItem]=useState(null);
  const [formOpen,setFormOpen]=useState(false);

  const [configOpen,setConfigOpen]=useState(false);
  const [configForm,setConfigForm]=useState({
    singleLevelMaxAmount:'50000',
    overdueDays:'3',
    urgentRequiresFinalAdmin:true,
    allowSelfApproval:false
  });
  const [savingConfig,setSavingConfig]=useState(false);

  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  const loadSummary=useCallback(async()=>{
    try{
      const r=await api.get('/approvals/summary');
      setSummary(r.data);
    }catch(e){
      setError(e.response?.data?.message||'Unable to load approval summary');
    }
  },[]);

  const loadConfig=useCallback(async()=>{
    try{
      const r=await api.get('/approvals/config');
      setConfigForm({
        singleLevelMaxAmount:String(r.data?.singleLevelMaxAmount??50000),
        overdueDays:String(r.data?.overdueDays??3),
        urgentRequiresFinalAdmin:Boolean(r.data?.urgentRequiresFinalAdmin),
        allowSelfApproval:Boolean(r.data?.allowSelfApproval)
      });
    }catch{
      // Non-critical if config endpoint isn't opened
    }
  },[]);

  const loadApprovals=useCallback(async()=>{
    setLoading(true);
    setError('');
    try{
      const params={filter:activeFilter,page,limit:12};
      if(search.trim()) params.search=search.trim();
      if(departmentFilter) params.department=departmentFilter;
      if(priorityFilter) params.priority=priorityFilter;

      const r=await api.get('/approvals',{params});
      setItems(r.data.items||[]);
      setTotal(Number(r.data.total||0));
      setPages(Math.max(1,Number(r.data.pages||1)));
    }catch(e){
      setError(e.response?.data?.message||'Unable to load approval queue');
    }finally{
      setLoading(false);
    }
  },[activeFilter,page,search,departmentFilter,priorityFilter]);

  useEffect(()=>{
    loadSummary();
    loadConfig();
  },[loadSummary,loadConfig]);

  useEffect(()=>{
    loadApprovals();
  },[loadApprovals]);

  function handleFilterTab(tabId){
    setActiveFilter(tabId);
    setPage(1);
  }

  function resetFilters(){
    setSearch('');
    setDepartmentFilter('');
    setPriorityFilter('');
    setActiveFilter(isApprover?'my_approvals':'pending');
    setPage(1);
  }

  function handleUpdated(){
    loadSummary();
    loadApprovals();
    setNotice('Approval workflow updated.');
  }

  async function saveWorkflowConfig(e){
    e.preventDefault();
    setError('');
    setNotice('');
    const threshold=Number(configForm.singleLevelMaxAmount);
    const days=Number(configForm.overdueDays);
    if(!Number.isFinite(threshold)||threshold<0){
      setError('Single-level approval threshold must be 0 or greater.');
      return;
    }
    if(!Number.isFinite(days)||days<1||days>60){
      setError('Overdue SLA days must be between 1 and 60.');
      return;
    }

    setSavingConfig(true);
    try{
      await api.put('/approvals/config',{
        singleLevelMaxAmount:threshold,
        overdueDays:Math.round(days),
        urgentRequiresFinalAdmin:Boolean(configForm.urgentRequiresFinalAdmin),
        allowSelfApproval:Boolean(configForm.allowSelfApproval)
      });
      setNotice('Approval workflow rules updated.');
      setConfigOpen(false);
      loadSummary();
      loadApprovals();
    }catch(err){
      setError(err.response?.data?.message||'Unable to update approval configuration');
    }finally{
      setSavingConfig(false);
    }
  }

  const kpiCards=useMemo(()=>[
    {
      label:'Total Pending Approvals',
      value:summary?.totalPendingApprovals??'—',
      icon:Clock,
      tone:'orange',
      sub:'Active queue',
      onClick:()=>handleFilterTab('pending')
    },
    {
      label:'Awaiting My Approval',
      value:summary?.awaitingMyApproval??'—',
      icon:UserCheck,
      tone:'gold',
      sub:isApprover?`Assigned to ${user?.role}`:'Approver action queue',
      onClick:()=>handleFilterTab('my_approvals')
    },
    {
      label:'Approved',
      value:summary?.approved??'—',
      icon:CheckCircle2,
      tone:'green',
      sub:'Approved & fulfilled',
      onClick:()=>handleFilterTab('approved')
    },
    {
      label:'Rejected',
      value:summary?.rejected??'—',
      icon:XCircle,
      tone:'red',
      sub:'Declined requests',
      onClick:()=>handleFilterTab('rejected')
    },
    {
      label:'Overdue Approvals',
      value:summary?.overdueApprovals??'—',
      icon:AlertTriangle,
      tone:'purple',
      sub:'Past SLA due date',
      onClick:()=>handleFilterTab('overdue')
    }
  ],[summary,isApprover,user?.role]);

  const departments=summary?.filters?.departments||[];
  const hasFilters=Boolean(search.trim()||departmentFilter||priorityFilter);

  return (
    <motion.div
      className="approvals-page"
      initial={{opacity:0,y:8}}
      animate={{opacity:1,y:0}}
      transition={{duration:0.24,ease:'easeInOut'}}
    >
      <div className="page-title-row purchases-header">
        <div>
          <h1>Approval Workflow</h1>
          <p>Review submitted purchase requests, inspect multi-level approval chains, and record decisions.</p>
        </div>

        <div className="purchases-header-actions">
          <Link to="/dashboard/purchases" className="ghost-btn">
            <ShoppingCart size={16}/> Purchase Requests
          </Link>
          {isSuperAdmin&&(
            <button
              type="button"
              className={`ghost-btn${configOpen?' active-filter':''}`}
              onClick={()=>setConfigOpen(v=>!v)}
            >
              <SlidersHorizontal size={15}/> Workflow Rules
            </button>
          )}
        </div>
      </div>

      <div className="approvals-kpi-grid">
        {kpiCards.map((card,i)=>{
          const Icon=card.icon;
          return (
            <motion.button
              type="button"
              key={card.label}
              className={`stat-card approvals-kpi-card ${card.tone}`}
              onClick={card.onClick}
              initial={reduceMotion?false:{opacity:0,y:10}}
              animate={{opacity:1,y:0}}
              transition={{duration:reduceMotion?0:0.28,delay:reduceMotion?0:i*0.055,ease:'easeOut'}}
              whileHover={reduceMotion?undefined:{y:-3,transition:{duration:0.18,ease:'easeOut'}}}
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

      {configOpen&&isSuperAdmin&&(
        <form className="panel workflow-config-panel" onSubmit={saveWorkflowConfig}>
          <div className="form-header">
            <div>
              <h2>Configurable Approval Rules</h2>
              <p className="config-subtitle">
                Requests above the single-level limit (or Urgent requests when enabled) require sequential Manager + Super Admin approval.
              </p>
            </div>
            <button type="button" className="ghost-btn compact" onClick={()=>setConfigOpen(false)}>
              <X size={14}/> Close
            </button>
          </div>

          <div className="workflow-config-grid">
            <label>
              <span>Single-Level Approval Limit (INR)</span>
              <input
                type="number"
                min="0"
                step="100"
                value={configForm.singleLevelMaxAmount}
                onChange={e=>setConfigForm(p=>({...p,singleLevelMaxAmount:e.target.value}))}
              />
            </label>

            <label>
              <span>Overdue Approval SLA (Days)</span>
              <input
                type="number"
                min="1"
                max="60"
                value={configForm.overdueDays}
                onChange={e=>setConfigForm(p=>({...p,overdueDays:e.target.value}))}
              />
            </label>

            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={configForm.urgentRequiresFinalAdmin}
                onChange={e=>setConfigForm(p=>({...p,urgentRequiresFinalAdmin:e.target.checked}))}
              />
              <span>Urgent priority always requires Super Admin final approval</span>
            </label>

            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={configForm.allowSelfApproval}
                onChange={e=>setConfigForm(p=>({...p,allowSelfApproval:e.target.checked}))}
              />
              <span>Allow approvers to approve their own requests</span>
            </label>
          </div>

          <div className="form-actions">
            <button type="submit" className="primary-btn" disabled={savingConfig}>
              <Save size={14}/> {savingConfig?'Saving...':'Save Rules'}
            </button>
          </div>
        </form>
      )}

      <section className="panel list-panel">
        <div className="panel-heading">
          <h2>
            Approval Queue
            <small> ({total} matching record{total===1?'':'s'})</small>
          </h2>
        </div>

        <div className="range-pills-row" role="tablist" aria-label="Approval status filters">
          {FILTER_TABS.map(tab=>(
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeFilter===tab.id}
              className={`range-pill${activeFilter===tab.id?' active':''}`}
              onClick={()=>handleFilterTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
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
              aria-label="Search approval requests"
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
              aria-label="Filter approvals by department"
            >
              <option value="">All Departments</option>
              {departments.map(d=><option key={d} value={d}>{d}</option>)}
            </select>

            <select
              className="filter-select"
              value={priorityFilter}
              onChange={e=>{
                setPriorityFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter approvals by priority"
            >
              <option value="">All Priorities</option>
              {PURCHASE_PRIORITIES.map(p=><option key={p} value={p}>{p}</option>)}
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
                <th>Request ID</th>
                <th>Purchase Title</th>
                <th>Requested By</th>
                <th>Department</th>
                <th>Amount</th>
                <th>Priority</th>
                <th>Submission Date</th>
                <th>Current Approver</th>
                <th>Approval Level</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading?(
                <tr>
                  <td colSpan="11" className="empty-row">Loading approval requests...</td>
                </tr>
              ):items.length?(
                items.map(item=>{
                  const isOverdue=
                    item.status==='Pending Approval'&&
                    item.dueBy&&
                    new Date(item.dueBy).getTime()<Date.now();
                  const levelLabel=item.totalApprovalLevels
                    ?`Level ${item.approvalLevel||1} of ${item.totalApprovalLevels}`
                    :'—';

                  return (
                    <tr
                      key={item._id}
                      className="clickable-row"
                      onClick={()=>setDetailId(item._id)}
                    >
                      <td>
                        <div className="request-id-stack">
                          <span className="request-id-pill">{item.requestId}</span>
                          {isOverdue&&<span className="overdue-tag">Overdue</span>}
                        </div>
                      </td>
                      <td>
                        <div className="service-cell">
                          <div>
                            <b>{item.title}</b>
                            <small>{item.provider} • {item.itemName}</small>
                          </div>
                        </div>
                      </td>
                      <td>{item.requestedByName||item.requestedBy?.name||'—'}</td>
                      <td>{item.department}</td>
                      <td className="amount-cell">{formatINR(item.estimatedAmount)}</td>
                      <td>
                        <span className={`status ${getPriorityBadgeClass(item.priority)}`}>{item.priority}</span>
                      </td>
                      <td>{formatShortDate(item.submittedAt||item.requestDate)}</td>
                      <td>{item.currentApproverRole||'Completed / Closed'}</td>
                      <td>{levelLabel}</td>
                      <td>
                        <span className={`status ${getStatusBadgeClass(item.status)}`}>{item.status}</span>
                      </td>
                      <td onClick={e=>e.stopPropagation()}>
                        <div className="table-actions">
                          <button
                            type="button"
                            className="action-btn"
                            title="Inspect and act on request"
                            aria-label={`Review ${item.requestId}`}
                            onClick={()=>setDetailId(item._id)}
                          >
                            <Eye size={14}/>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ):(
                <tr>
                  <td colSpan="11" className="empty-row">
                    {activeFilter==='my_approvals'
                      ?'No purchase requests are currently awaiting your approval.'
                      :'No approval records match the selected filter.'}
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

      <PurchaseDetailModal
        requestIdOrId={detailId}
        user={user}
        onClose={()=>setDetailId(null)}
        onUpdated={handleUpdated}
        onEditDraft={reqItem=>{
          setEditingItem(reqItem);
          setFormOpen(true);
        }}
      />

      <PurchaseFormModal
        open={formOpen}
        editingItem={editingItem}
        user={user}
        onClose={()=>{
          setFormOpen(false);
          setEditingItem(null);
        }}
        onSaved={()=>{
          loadSummary();
          loadApprovals();
          setNotice('Purchase request updated.');
        }}
      />
    </motion.div>
  );
}
