import {useCallback,useEffect,useMemo,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {AnimatePresence,motion} from 'framer-motion';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  X,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  CheckCircle2
} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import api from '../services/api';
import '../styles/services-search.css';

const BILLING_CYCLES=['Monthly','Quarterly','Yearly','One-time'];
const STATUS_OPTIONS=['Active','Upcoming','Expired','Cancelled'];
export const DEFAULT_CATEGORIES=[
  'Cloud Services',
  'Software Licenses',
  'Developer Tools',
  'Domains & Hosting',
  'AI & APIs',
  'Security',
  'Other'
];
const SORT_OPTIONS=[
  {value:'renewal_asc',label:'Renewal Date (Soonest)'},
  {value:'renewal_desc',label:'Renewal Date (Latest)'},
  {value:'amount_desc',label:'Amount (High to Low)'},
  {value:'amount_asc',label:'Amount (Low to High)'},
  {value:'name_asc',label:'Name (A - Z)'},
  {value:'name_desc',label:'Name (Z - A)'},
  {value:'newest',label:'Recently Added'}
];

const EMPTY_FORM={
  name:'',
  provider:'',
  category:'Cloud Services',
  plan:'',
  department:'',
  amount:'',
  billingCycle:'Yearly',
  status:'Active',
  startDate:'',
  renewalDate:'',
  autoRenew:false,
  notes:''
};

function toDateInput(val){
  if(!val) return '';
  const d=new Date(val);
  if(Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0,10);
}

function formatDateDisplay(val){
  if(!val) return '—';
  const d=new Date(val);
  if(Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
}

function getStatusClass(status){
  if(status==='Active') return 'success';
  if(status==='Upcoming') return 'upcoming';
  if(status==='Expired') return 'danger';
  return 'neutral';
}

function validateForm(values){
  const errs={};
  const name=values.name.trim();
  const provider=values.provider.trim();

  if(name.length<2) errs.name='Service name must be at least 2 characters.';
  if(provider.length<2) errs.provider='Provider name must be at least 2 characters.';

  if(values.amount!==''){
    const amountNum=Number(values.amount);
    if(!Number.isFinite(amountNum)||amountNum<0){
      errs.amount='Amount must be a valid number of 0 or greater.';
    }
  }

  if(!BILLING_CYCLES.includes(values.billingCycle)){
    errs.billingCycle='Please select a valid billing cycle.';
  }

  if(!STATUS_OPTIONS.includes(values.status)){
    errs.status='Please select a valid status.';
  }

  if(values.startDate&&values.renewalDate&&new Date(values.renewalDate)<new Date(values.startDate)){
    errs.renewalDate='Renewal date cannot be earlier than start date.';
  }

  return errs;
}

export default function Services(){
  const {user}=useAuth();
  const [searchParams]=useSearchParams();
  const canManage=['Super Admin','Manager'].includes(user?.role);
  const canDelete=user?.role==='Super Admin';

  const [items,setItems]=useState([]);
  const [total,setTotal]=useState(0);
  const [page,setPage]=useState(1);
  const [pages,setPages]=useState(1);
  const [loading,setLoading]=useState(true);

  const [search,setSearch]=useState(()=>searchParams.get('search')||'');
  const [statusFilter,setStatusFilter]=useState('');
  const [categoryFilter,setCategoryFilter]=useState('');
  const [sort,setSort]=useState('renewal_asc');

  const [formOpen,setFormOpen]=useState(()=>searchParams.get('new')==='1');
  const [editingId,setEditingId]=useState(null);
  const [formData,setFormData]=useState(EMPTY_FORM);
  const [fieldErrors,setFieldErrors]=useState({});
  const [saving,setSaving]=useState(false);

  const [confirmDeleteId,setConfirmDeleteId]=useState(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  useEffect(()=>{
    const urlSearch=searchParams.get('search')||'';
    setSearch(urlSearch);
    setPage(1);
    if(searchParams.get('new')==='1'&&canManage){
      setEditingId(null);
      setFormData(EMPTY_FORM);
      setFieldErrors({});
      setFormOpen(true);
    }
  },[searchParams,canManage]);

  const load=useCallback(async()=>{
    setLoading(true);
    setError('');
    try{
      const params={page,limit:12,sort};
      if(search.trim()) params.search=search.trim();
      if(statusFilter) params.status=statusFilter;
      if(categoryFilter) params.category=categoryFilter;
      const r=await api.get('/services',{params});
      setItems(r.data.items||[]);
      setTotal(Number(r.data.total||0));
      setPages(Math.max(1,Number(r.data.pages||1)));
    }catch(e){
      setError(e.response?.data?.message||'Unable to load services');
    }finally{
      setLoading(false);
    }
  },[page,sort,search,statusFilter,categoryFilter]);

  useEffect(()=>{
    load();
  },[load]);

  const categoryOptions=useMemo(()=>{
    const set=new Set(DEFAULT_CATEGORIES);
    items.forEach(item=>{
      if(item.category) set.add(item.category);
    });
    return Array.from(set);
  },[items]);

  const hasActiveFilters=Boolean(search.trim()||statusFilter||categoryFilter||sort!=='renewal_asc');

  function updateField(name,value){
    setFormData(prev=>({...prev,[name]:value}));
    if(fieldErrors[name]){
      setFieldErrors(prev=>{
        const next={...prev};
        delete next[name];
        return next;
      });
    }
  }

  function openCreateForm(){
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setFieldErrors({});
    setError('');
    setNotice('');
    setFormOpen(prev=>!prev);
  }

  function openEditForm(service){
    setEditingId(service._id);
    setFormData({
      name:service.name||'',
      provider:service.provider||'',
      category:service.category||'Other',
      plan:service.plan||'',
      department:service.department||'',
      amount:service.amount!==undefined&&service.amount!==null?String(service.amount):'',
      billingCycle:BILLING_CYCLES.includes(service.billingCycle)?service.billingCycle:'Yearly',
      status:STATUS_OPTIONS.includes(service.status)?service.status:'Active',
      startDate:toDateInput(service.startDate),
      renewalDate:toDateInput(service.renewalDate),
      autoRenew:Boolean(service.autoRenew),
      notes:service.notes||''
    });
    setFieldErrors({});
    setError('');
    setNotice('');
    setFormOpen(true);
  }

  function closeForm(){
    setFormOpen(false);
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setFieldErrors({});
  }

  async function handleSubmit(e){
    e.preventDefault();
    setError('');
    setNotice('');
    const errs=validateForm(formData);
    if(Object.keys(errs).length){
      setFieldErrors(errs);
      return;
    }

    const payload={
      name:formData.name.trim(),
      provider:formData.provider.trim(),
      category:formData.category.trim()||'Other',
      plan:formData.plan.trim(),
      department:formData.department.trim()||'Unassigned',
      amount:formData.amount===''?0:Number(formData.amount),
      billingCycle:formData.billingCycle,
      status:formData.status,
      startDate:formData.startDate||null,
      renewalDate:formData.renewalDate||null,
      autoRenew:Boolean(formData.autoRenew),
      notes:formData.notes.trim()
    };

    setSaving(true);
    try{
      if(editingId){
        await api.patch(`/services/${editingId}`,payload);
        setNotice(`Updated "${payload.name}" successfully.`);
      }else{
        await api.post('/services',payload);
        setNotice(`Added "${payload.name}" successfully.`);
      }
      closeForm();
      await load();
    }catch(err){
      const serverErrors=err.response?.data?.errors;
      if(serverErrors&&typeof serverErrors==='object') setFieldErrors(serverErrors);
      setError(err.response?.data?.message||'Could not save service');
    }finally{
      setSaving(false);
    }
  }

  async function handleDelete(service){
    setError('');
    setNotice('');
    try{
      await api.delete(`/services/${service._id}`);
      setConfirmDeleteId(null);
      setNotice(`Deleted "${service.name}".`);
      if(items.length===1&&page>1){
        setPage(p=>p-1);
      }else{
        await load();
      }
    }catch(err){
      setError(err.response?.data?.message||'Could not delete service');
    }
  }

  function resetFilters(){
    setSearch('');
    setStatusFilter('');
    setCategoryFilter('');
    setSort('renewal_asc');
    setPage(1);
  }

  return (
    <motion.div
      className="services-page"
      initial={{opacity:0,y:8}}
      animate={{opacity:1,y:0}}
      transition={{duration:0.24,ease:'easeInOut'}}
    >
      <div className="page-title-row">
        <div>
          <h1>Services & Subscriptions</h1>
          <p>Manage technology services and recurring subscriptions.</p>
        </div>
        {canManage?(
          <button type="button" className="primary-btn" onClick={openCreateForm}>
            {formOpen&&!editingId?<X size={17}/>:<Plus size={17}/>}
            {formOpen&&!editingId?'Close Form':'Add Service'}
          </button>
        ):(
          <span className="role-readonly-pill">Read-only access</span>
        )}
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

      <AnimatePresence initial={false}>
        {formOpen&&canManage&&(
          <motion.form
            className="panel service-form"
            onSubmit={handleSubmit}
            noValidate
            initial={{opacity:0,y:-8}}
            animate={{opacity:1,y:0}}
            exit={{opacity:0,y:-8}}
            transition={{duration:0.2,ease:'easeInOut'}}
          >
          <div className="form-header">
            <h2>{editingId?'Edit Service / Subscription':'Register New Service / Subscription'}</h2>
            <button type="button" className="ghost-btn" onClick={closeForm}>
              <X size={15}/> Cancel
            </button>
          </div>

          <div className="form-grid">
            <label>
              <span>Service name *</span>
              <input
                name="name"
                value={formData.name}
                onChange={e=>updateField('name',e.target.value)}
                placeholder="e.g. Google Workspace"
                aria-invalid={Boolean(fieldErrors.name)}
                required
              />
              {fieldErrors.name&&<small className="field-error">{fieldErrors.name}</small>}
            </label>

            <label>
              <span>Provider *</span>
              <input
                name="provider"
                value={formData.provider}
                onChange={e=>updateField('provider',e.target.value)}
                placeholder="e.g. Google LLC"
                aria-invalid={Boolean(fieldErrors.provider)}
                required
              />
              {fieldErrors.provider&&<small className="field-error">{fieldErrors.provider}</small>}
            </label>

            <label>
              <span>Category</span>
              <input
                name="category"
                list="primepro-categories"
                value={formData.category}
                onChange={e=>updateField('category',e.target.value)}
                placeholder="Cloud Services"
              />
              <datalist id="primepro-categories">
                {DEFAULT_CATEGORIES.map(c=><option key={c} value={c}/>)}
              </datalist>
            </label>

            <label>
              <span>Plan</span>
              <input
                name="plan"
                value={formData.plan}
                onChange={e=>updateField('plan',e.target.value)}
                placeholder="e.g. Business Standard"
              />
            </label>

            <label>
              <span>Department</span>
              <input
                name="department"
                list="primepro-departments"
                value={formData.department}
                onChange={e=>updateField('department',e.target.value)}
                placeholder="e.g. Engineering"
              />
              <datalist id="primepro-departments">
                {['Engineering','Operations','IT','Product','Finance','Human Resources','Marketing'].map(d=>(
                  <option key={d} value={d}/>
                ))}
              </datalist>
            </label>

            <label>
              <span>Amount (INR)</span>
              <input
                name="amount"
                type="number"
                min="0"
                step="0.01"
                value={formData.amount}
                onChange={e=>updateField('amount',e.target.value)}
                placeholder="0"
                aria-invalid={Boolean(fieldErrors.amount)}
              />
              {fieldErrors.amount&&<small className="field-error">{fieldErrors.amount}</small>}
            </label>

            <label>
              <span>Billing cycle</span>
              <select
                name="billingCycle"
                value={formData.billingCycle}
                onChange={e=>updateField('billingCycle',e.target.value)}
                aria-invalid={Boolean(fieldErrors.billingCycle)}
              >
                {BILLING_CYCLES.map(c=><option key={c} value={c}>{c}</option>)}
              </select>
              {fieldErrors.billingCycle&&<small className="field-error">{fieldErrors.billingCycle}</small>}
            </label>

            <label>
              <span>Status</span>
              <select
                name="status"
                value={formData.status}
                onChange={e=>updateField('status',e.target.value)}
                aria-invalid={Boolean(fieldErrors.status)}
              >
                {STATUS_OPTIONS.map(s=><option key={s} value={s}>{s}</option>)}
              </select>
              {fieldErrors.status&&<small className="field-error">{fieldErrors.status}</small>}
            </label>

            <label>
              <span>Start date</span>
              <input
                name="startDate"
                type="date"
                value={formData.startDate}
                onChange={e=>updateField('startDate',e.target.value)}
                aria-invalid={Boolean(fieldErrors.startDate)}
              />
              {fieldErrors.startDate&&<small className="field-error">{fieldErrors.startDate}</small>}
            </label>

            <label>
              <span>Renewal date</span>
              <input
                name="renewalDate"
                type="date"
                value={formData.renewalDate}
                onChange={e=>updateField('renewalDate',e.target.value)}
                aria-invalid={Boolean(fieldErrors.renewalDate)}
              />
              {fieldErrors.renewalDate&&<small className="field-error">{fieldErrors.renewalDate}</small>}
            </label>

            <label className="form-notes-field">
              <span>Notes</span>
              <input
                name="notes"
                value={formData.notes}
                onChange={e=>updateField('notes',e.target.value)}
                placeholder="Optional license or owner notes"
              />
            </label>

            <label className="checkbox-field">
              <input
                name="autoRenew"
                type="checkbox"
                checked={formData.autoRenew}
                onChange={e=>updateField('autoRenew',e.target.checked)}
              />
              <span>Auto-renew enabled</span>
            </label>
          </div>

          <div className="form-actions">
            <button type="submit" className="primary-btn" disabled={saving}>
              {saving?'Saving...':editingId?'Update Service':'Save Service'}
            </button>
            <button type="button" className="ghost-btn" onClick={closeForm} disabled={saving}>
              Cancel
            </button>
          </div>
          </motion.form>
        )}
      </AnimatePresence>

      <section className="panel list-panel">
        <div className="list-toolbar services-toolbar">
          <div className="search compact services-search">
            <Search size={16} className="services-search-icon"/>
            <input
              value={search}
              onChange={e=>{
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search services, providers, categories..."
              aria-label="Search services"
            />
          </div>

          <div className="filter-controls">
            <select
              className="filter-select"
              value={statusFilter}
              onChange={e=>{
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by status"
            >
              <option value="">All Statuses</option>
              {STATUS_OPTIONS.map(s=><option key={s} value={s}>{s}</option>)}
            </select>

            <select
              className="filter-select"
              value={categoryFilter}
              onChange={e=>{
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by category"
            >
              <option value="">All Categories</option>
              {categoryOptions.map(c=><option key={c} value={c}>{c}</option>)}
            </select>

            <select
              className="filter-select"
              value={sort}
              onChange={e=>{
                setSort(e.target.value);
                setPage(1);
              }}
              aria-label="Sort services"
            >
              {SORT_OPTIONS.map(opt=><option key={opt.value} value={opt.value}>{opt.label}</option>)}
            </select>

            {hasActiveFilters&&(
              <button type="button" className="ghost-btn compact" onClick={resetFilters}>
                <RotateCcw size={13}/> Reset
              </button>
            )}

            <span className="record-count">{total} record{total===1?'':'s'}</span>
          </div>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Service / Provider</th>
                <th>Category</th>
                <th>Plan / Cycle</th>
                <th>Department</th>
                <th>Amount</th>
                <th>Next Renewal</th>
                <th>Status</th>
                {canManage&&<th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {loading?(
                <tr>
                  <td colSpan={canManage?8:7} className="empty-row">
                    Loading services...
                  </td>
                </tr>
              ):items.length?(
                items.map(s=>(
                  <tr key={s._id}>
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
                    <td>{s.category||'Other'}</td>
                    <td>
                      <div className="plan-cell">
                        <span>{s.plan||'—'}</span>
                        <small>{s.billingCycle||'Yearly'}</small>
                      </div>
                    </td>
                    <td>{s.department||'Unassigned'}</td>
                    <td className="amount-cell">₹{Number(s.amount||0).toLocaleString('en-IN')}</td>
                    <td>{formatDateDisplay(s.renewalDate)}</td>
                    <td>
                      <span className={`status ${getStatusClass(s.status)}`}>{s.status||'Active'}</span>
                    </td>
                    {canManage&&(
                      <td>
                        <div className="table-actions">
                          <button
                            type="button"
                            className="action-btn"
                            onClick={()=>openEditForm(s)}
                            title="Edit service"
                            aria-label={`Edit ${s.name}`}
                          >
                            <Pencil size={14}/>
                          </button>
                          {canDelete&&(
                            confirmDeleteId===s._id?(
                              <div className="confirm-delete-group">
                                <button
                                  type="button"
                                  className="action-btn confirm"
                                  onClick={()=>handleDelete(s)}
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  className="action-btn"
                                  onClick={()=>setConfirmDeleteId(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            ):(
                              <button
                                type="button"
                                className="action-btn danger"
                                onClick={()=>setConfirmDeleteId(s._id)}
                                title="Delete service"
                                aria-label={`Delete ${s.name}`}
                              >
                                <Trash2 size={14}/>
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              ):(
                <tr>
                  <td colSpan={canManage?8:7} className="empty-row">
                    {hasActiveFilters
                      ?'No services match your current search or filters.'
                      :'No service records yet. Add your first service to populate this list.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {pages>1&&(
          <div className="pagination-bar">
            <span>
              Page {page} of {pages} ({total} total)
            </span>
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
    </motion.div>
  );
}
