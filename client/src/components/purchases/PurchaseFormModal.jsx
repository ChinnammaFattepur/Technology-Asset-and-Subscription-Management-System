import {useEffect,useMemo,useState} from 'react';
import {AnimatePresence,motion} from 'framer-motion';
import {X,Plus,Trash2,FileText,Send,Save,AlertTriangle} from 'lucide-react';
import api from '../../services/api';
import {
  DEFAULT_PURCHASE_CATEGORIES,
  formatINR,
  PURCHASE_PRIORITIES
} from './purchaseHelpers';

const EMPTY_FORM={
  title:'',
  description:'',
  department:'Engineering',
  provider:'',
  category:'Software Licenses',
  itemName:'',
  quantity:'1',
  unitPrice:'',
  priority:'Medium',
  expectedPurchaseDate:'',
  businessJustification:'',
  attachments:[]
};

function toDateInput(val){
  if(!val) return '';
  const d=new Date(val);
  if(Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0,10);
}

function validatePurchaseForm(values,{isEdit=false}={}){
  const errs={};
  if(values.title.trim().length<3) errs.title='Purchase title must be at least 3 characters.';
  if(!values.department.trim()) errs.department='Department is required.';
  if(values.provider.trim().length<2) errs.provider='Vendor / Provider must be at least 2 characters.';
  if(values.itemName.trim().length<2) errs.itemName='Item name must be at least 2 characters.';

  const qty=Number(values.quantity);
  if(!Number.isFinite(qty)||qty<1||!Number.isInteger(qty)){
    errs.quantity='Quantity must be a whole number of at least 1.';
  }

  const price=Number(values.unitPrice);
  if(!Number.isFinite(price)||price<=0){
    errs.unitPrice='Unit price must be greater than 0.';
  }

  if(!values.expectedPurchaseDate){
    errs.expectedPurchaseDate='Expected purchase date is required.';
  }else if(!isEdit){
    const now=new Date();
    const todayStr=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
    if(values.expectedPurchaseDate<todayStr){
      errs.expectedPurchaseDate='Expected purchase date cannot be in the past.';
    }
  }

  if(values.businessJustification.trim().length<5){
    errs.businessJustification='Business justification must be at least 5 characters.';
  }

  return errs;
}

export default function PurchaseFormModal({open,editingItem,user,onClose,onSaved}){
  const [form,setForm]=useState(EMPTY_FORM);
  const [fieldErrors,setFieldErrors]=useState({});
  const [docName,setDocName]=useState('');
  const [docUrl,setDocUrl]=useState('');
  const [docError,setDocError]=useState('');
  const [confirmSubmit,setConfirmSubmit]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');

  useEffect(()=>{
    if(!open) return;
    if(editingItem){
      setForm({
        title:editingItem.title||'',
        description:editingItem.description||'',
        department:editingItem.department||'Engineering',
        provider:editingItem.provider||'',
        category:editingItem.category||'Software Licenses',
        itemName:editingItem.itemName||'',
        quantity:String(editingItem.quantity||1),
        unitPrice:String(editingItem.unitPrice||''),
        priority:editingItem.priority||'Medium',
        expectedPurchaseDate:toDateInput(editingItem.expectedPurchaseDate),
        businessJustification:editingItem.businessJustification||'',
        attachments:Array.isArray(editingItem.attachments)?editingItem.attachments:[]
      });
    }else{
      const deptName=
        typeof user?.department==='string'&&!/^[a-f\d]{24}$/i.test(user.department)
          ?user.department
          :(user?.department?.name||'Engineering');
      setForm({
        ...EMPTY_FORM,
        department:deptName
      });
    }
    setFieldErrors({});
    setDocName('');
    setDocUrl('');
    setDocError('');
    setConfirmSubmit(false);
    setError('');
  },[open,editingItem,user]);

  useEffect(()=>{
    if(!open) return;
    const onEscape=e=>{
      if(e.key==='Escape') onClose();
    };
    window.addEventListener('keydown',onEscape);
    return ()=>window.removeEventListener('keydown',onEscape);
  },[open,onClose]);

  const calculatedTotal=useMemo(()=>{
    const q=Number(form.quantity);
    const p=Number(form.unitPrice);
    if(!Number.isFinite(q)||!Number.isFinite(p)||q<1||p<=0) return 0;
    return Math.round(q*p*100)/100;
  },[form.quantity,form.unitPrice]);

  function setField(key,value){
    setForm(prev=>({...prev,[key]:value}));
    if(fieldErrors[key]){
      setFieldErrors(prev=>{
        const next={...prev};
        delete next[key];
        return next;
      });
    }
  }

  function addAttachment(){
    setDocError('');
    const name=docName.trim();
    const url=docUrl.trim();
    if(!name){
      setDocError('Enter a document title or filename.');
      return;
    }
    if(url&&!/^(https?:\/\/|\/)/i.test(url)){
      setDocError('URL must start with https://, http://, or /.');
      return;
    }
    setForm(prev=>({
      ...prev,
      attachments:[...prev.attachments,{name,url,type:'document',size:0}]
    }));
    setDocName('');
    setDocUrl('');
  }

  function removeAttachment(idx){
    setForm(prev=>({
      ...prev,
      attachments:prev.attachments.filter((_,i)=>i!==idx)
    }));
  }

  function prepareSubmission(submitNow){
    setError('');
    const errs=validatePurchaseForm(form,{isEdit:Boolean(editingItem)});
    if(Object.keys(errs).length){
      setFieldErrors(errs);
      return;
    }
    if(submitNow){
      setConfirmSubmit(true);
      return;
    }
    persistPurchase(false);
  }

  async function persistPurchase(submitNow){
    setSaving(true);
    setError('');
    const payload={
      title:form.title.trim(),
      description:form.description.trim(),
      department:form.department.trim(),
      provider:form.provider.trim(),
      category:form.category.trim()||'Software Licenses',
      itemName:form.itemName.trim(),
      quantity:Number(form.quantity),
      unitPrice:Number(form.unitPrice),
      priority:form.priority,
      expectedPurchaseDate:form.expectedPurchaseDate,
      businessJustification:form.businessJustification.trim(),
      attachments:form.attachments,
      submitNow
    };

    try{
      let saved;
      if(editingItem){
        const res=await api.patch(`/purchases/${editingItem._id}`,payload);
        saved=res.data;
        if(submitNow&&editingItem.status==='Draft'){
          const sub=await api.post(`/purchases/${editingItem._id}/submit`);
          saved=sub.data;
        }else if(submitNow&&editingItem.status==='Changes Requested'){
          const resub=await api.post(`/approvals/${editingItem._id}/resubmit`);
          saved=resub.data;
        }
      }else{
        const res=await api.post('/purchases',payload);
        saved=res.data;
      }
      setConfirmSubmit(false);
      onSaved(saved,submitNow);
      onClose();
    }catch(err){
      const serverErrs=err.response?.data?.errors;
      if(serverErrs&&typeof serverErrs==='object') setFieldErrors(serverErrs);
      setError(err.response?.data?.message||'Could not save purchase request');
      setConfirmSubmit(false);
    }finally{
      setSaving(false);
    }
  }

  return (
    <AnimatePresence>
      {open&&(
        <motion.div
          className="modal-backdrop"
          onClick={onClose}
          role="presentation"
          initial={{opacity:0}}
          animate={{opacity:1}}
          exit={{opacity:0}}
          transition={{duration:0.18}}
        >
          <motion.div
            className="modal-card purchase-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="purchase-form-title"
            onClick={e=>e.stopPropagation()}
            initial={{opacity:0,y:16,scale:0.98}}
            animate={{opacity:1,y:0,scale:1}}
            exit={{opacity:0,y:12,scale:0.98}}
            transition={{duration:0.2,ease:'easeInOut'}}
          >
          <div className="modal-head">
            <div>
              <h2 id="purchase-form-title">
                {editingItem?`Edit Purchase Request (${editingItem.requestId})`:'Create Purchase Request'}
              </h2>
              <p>Requested by {user?.name||'Authenticated User'} ({user?.role||'Employee'})</p>
            </div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close form">
              <X size={18}/>
            </button>
          </div>

          {error&&<div className="feedback-banner error" role="alert"><span>{error}</span></div>}

          <form className="purchase-form-body" onSubmit={e=>{e.preventDefault();prepareSubmission(true);}} noValidate>
            <div className="purchase-form-grid">
              <label className="span-2">
                <span>Purchase Title *</span>
                <input
                  value={form.title}
                  onChange={e=>setField('title',e.target.value)}
                  placeholder="e.g. Figma Organization Annual Seats"
                  aria-invalid={Boolean(fieldErrors.title)}
                />
                {fieldErrors.title&&<small className="field-error">{fieldErrors.title}</small>}
              </label>

              <label>
                <span>Department *</span>
                <input
                  list="purchase-dept-list"
                  value={form.department}
                  onChange={e=>setField('department',e.target.value)}
                  placeholder="e.g. Engineering"
                  aria-invalid={Boolean(fieldErrors.department)}
                />
                <datalist id="purchase-dept-list">
                  {['Engineering','Operations','IT','Product','Finance','Human Resources','Security'].map(d=>(
                    <option key={d} value={d}/>
                  ))}
                </datalist>
                {fieldErrors.department&&<small className="field-error">{fieldErrors.department}</small>}
              </label>

              <label>
                <span>Requested By</span>
                <input value={user?.name||''} readOnly disabled/>
              </label>

              <label>
                <span>Vendor / Provider *</span>
                <input
                  value={form.provider}
                  onChange={e=>setField('provider',e.target.value)}
                  placeholder="e.g. Figma Inc."
                  aria-invalid={Boolean(fieldErrors.provider)}
                />
                {fieldErrors.provider&&<small className="field-error">{fieldErrors.provider}</small>}
              </label>

              <label>
                <span>Purchase Category</span>
                <select value={form.category} onChange={e=>setField('category',e.target.value)}>
                  {DEFAULT_PURCHASE_CATEGORIES.map(c=><option key={c} value={c}>{c}</option>)}
                </select>
              </label>

              <label>
                <span>Item Name *</span>
                <input
                  value={form.itemName}
                  onChange={e=>setField('itemName',e.target.value)}
                  placeholder="e.g. Design Editor Seat"
                  aria-invalid={Boolean(fieldErrors.itemName)}
                />
                {fieldErrors.itemName&&<small className="field-error">{fieldErrors.itemName}</small>}
              </label>

              <label>
                <span>Purchase Priority *</span>
                <select value={form.priority} onChange={e=>setField('priority',e.target.value)}>
                  {PURCHASE_PRIORITIES.map(p=><option key={p} value={p}>{p}</option>)}
                </select>
              </label>

              <label>
                <span>Quantity *</span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={form.quantity}
                  onChange={e=>setField('quantity',e.target.value)}
                  aria-invalid={Boolean(fieldErrors.quantity)}
                />
                {fieldErrors.quantity&&<small className="field-error">{fieldErrors.quantity}</small>}
              </label>

              <label>
                <span>Unit Price (INR) *</span>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={form.unitPrice}
                  onChange={e=>setField('unitPrice',e.target.value)}
                  placeholder="0"
                  aria-invalid={Boolean(fieldErrors.unitPrice)}
                />
                {fieldErrors.unitPrice&&<small className="field-error">{fieldErrors.unitPrice}</small>}
              </label>

              <label>
                <span>Estimated Total Amount</span>
                <input value={formatINR(calculatedTotal)} readOnly className="calculated-total-input"/>
              </label>

              <label>
                <span>Expected Purchase Date *</span>
                <input
                  type="date"
                  value={form.expectedPurchaseDate}
                  onChange={e=>setField('expectedPurchaseDate',e.target.value)}
                  aria-invalid={Boolean(fieldErrors.expectedPurchaseDate)}
                />
                {fieldErrors.expectedPurchaseDate&&<small className="field-error">{fieldErrors.expectedPurchaseDate}</small>}
              </label>

              <label className="span-2">
                <span>Purchase Description</span>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={e=>setField('description',e.target.value)}
                  placeholder="Scope, licensing tier, or deployment notes..."
                />
              </label>

              <label className="span-2">
                <span>Business Justification *</span>
                <textarea
                  rows={2}
                  value={form.businessJustification}
                  onChange={e=>setField('businessJustification',e.target.value)}
                  placeholder="Explain business need, expected ROI, or operational impact..."
                  aria-invalid={Boolean(fieldErrors.businessJustification)}
                />
                {fieldErrors.businessJustification&&<small className="field-error">{fieldErrors.businessJustification}</small>}
              </label>
            </div>

            <div className="attachments-builder">
              <div className="attachments-head">
                <b>Supporting Documents / Attachments</b>
                <span>Optional quotes, invoices, or approval specs</span>
              </div>
              <div className="attachment-input-row">
                <input
                  value={docName}
                  onChange={e=>setDocName(e.target.value)}
                  placeholder="Document name (e.g. Vendor Quote PDF)"
                />
                <input
                  value={docUrl}
                  onChange={e=>setDocUrl(e.target.value)}
                  placeholder="Document URL (https://... or /docs/...)"
                />
                <button type="button" className="ghost-btn compact" onClick={addAttachment}>
                  <Plus size={14}/> Add
                </button>
              </div>
              {docError&&<small className="field-error">{docError}</small>}
              {form.attachments.length>0&&(
                <div className="attachment-chips">
                  {form.attachments.map((att,idx)=>(
                    <div className="attachment-chip" key={`${att.name}-${idx}`}>
                      <FileText size={13}/>
                      <span>{att.name}</span>
                      <button type="button" onClick={()=>removeAttachment(idx)} aria-label={`Remove ${att.name}`}>
                        <Trash2 size={12}/>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {confirmSubmit&&(
              <div className="confirm-submit-box" role="alertdialog" aria-label="Confirm submission">
                <div className="confirm-copy">
                  <AlertTriangle size={18}/>
                  <div>
                    <b>Confirm Approval Submission</b>
                    <p>
                      Submit <strong>{form.title}</strong> for <strong>{formatINR(calculatedTotal)}</strong> to the approval workflow?
                    </p>
                  </div>
                </div>
                <div className="confirm-actions">
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={saving}
                    onClick={()=>persistPurchase(true)}
                  >
                    <Send size={14}/> {saving?'Submitting...':'Confirm Submit'}
                  </button>
                  <button type="button" className="ghost-btn" disabled={saving} onClick={()=>setConfirmSubmit(false)}>
                    Back
                  </button>
                </div>
              </div>
            )}

            <div className="modal-footer">
              {(!editingItem||editingItem.status==='Draft')&&(
                <button
                  type="button"
                  className="ghost-btn"
                  disabled={saving}
                  onClick={()=>prepareSubmission(false)}
                >
                  <Save size={14}/> Save Draft
                </button>
              )}
              <button type="submit" className="primary-btn" disabled={saving}>
                <Send size={14}/> {editingItem?.status==='Changes Requested'?'Save & Resubmit':'Submit for Approval'}
              </button>
              <button type="button" className="ghost-btn" onClick={onClose} disabled={saving}>
                Cancel
              </button>
            </div>
          </form>
        </motion.div>
      </motion.div>
      )}
    </AnimatePresence>
  );
}
