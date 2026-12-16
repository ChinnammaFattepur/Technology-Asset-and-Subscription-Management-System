import {useEffect,useMemo,useState} from 'react';
import {AnimatePresence,motion} from 'framer-motion';
import {
  X,
  Plus,
  Trash2,
  FileText,
  CreditCard,
  Info,
  Building2,
  Receipt
} from 'lucide-react';
import api from '../../services/api';
import {
  formatINR,
  PAYMENT_METHODS,
  toDateInput
} from './paymentHelpers';

const EMPTY_FORM={
  invoice:'',
  relatedService:'',
  relatedPurchase:'',
  provider:'',
  department:'Engineering',
  paymentAmount:'',
  paymentDate:'',
  dueDate:'',
  paymentMethod:'Bank Transfer',
  transactionReference:'',
  description:'',
  internalNotes:'',
  attachments:[]
};

function validateForm(values,selectedInvoice){
  const errs={};
  if(values.provider.trim().length<2) errs.provider='Provider must be at least 2 characters.';
  if(!values.department.trim()) errs.department='Department is required.';

  const amt=Number(values.paymentAmount);
  if(!Number.isFinite(amt)||amt<=0){
    errs.paymentAmount='Payment amount must be greater than 0.';
  }else if(selectedInvoice&&amt>Number(selectedInvoice.outstandingBalance||0)){
    errs.paymentAmount=`Amount cannot exceed invoice balance (${formatINR(selectedInvoice.outstandingBalance)}).`;
  }

  if(!values.paymentDate) errs.paymentDate='Payment date is required.';
  if(!values.dueDate) errs.dueDate='Due date is required.';
  if(!PAYMENT_METHODS.includes(values.paymentMethod)) errs.paymentMethod='Select a valid payment method.';

  return errs;
}

export default function PaymentFormModal({
  open,
  lookups,
  preselectedInvoice=null,
  onClose,
  onSaved
}){
  const [form,setForm]=useState(EMPTY_FORM);
  const [fieldErrors,setFieldErrors]=useState({});
  const [docName,setDocName]=useState('');
  const [docUrl,setDocUrl]=useState('');
  const [docError,setDocError]=useState('');
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');

  const invoices=lookups?.invoices||[];
  const services=lookups?.services||[];
  const purchases=lookups?.purchases||[];
  const providers=lookups?.providers||[];

  useEffect(()=>{
    if(!open) return;
    const today=new Date().toISOString().slice(0,10);
    if(preselectedInvoice){
      setForm({
        ...EMPTY_FORM,
        invoice:preselectedInvoice._id,
        relatedService:preselectedInvoice.relatedService?._id||preselectedInvoice.relatedService||'',
        relatedPurchase:preselectedInvoice.relatedPurchase?._id||preselectedInvoice.relatedPurchase||'',
        provider:preselectedInvoice.provider||'',
        department:preselectedInvoice.department||'Engineering',
        paymentAmount:String(preselectedInvoice.outstandingBalance||preselectedInvoice.totalAmount||''),
        paymentDate:today,
        dueDate:toDateInput(preselectedInvoice.dueDate)||today,
        description:`Payment for ${preselectedInvoice.invoiceNumber}`
      });
    }else{
      setForm({
        ...EMPTY_FORM,
        paymentDate:today,
        dueDate:today
      });
    }
    setFieldErrors({});
    setDocName('');
    setDocUrl('');
    setDocError('');
    setError('');
  },[open,preselectedInvoice]);

  useEffect(()=>{
    if(!open) return;
    const onEscape=e=>{if(e.key==='Escape') onClose();};
    window.addEventListener('keydown',onEscape);
    return ()=>window.removeEventListener('keydown',onEscape);
  },[open,onClose]);

  const selectedInvoice=useMemo(
    ()=>invoices.find(inv=>inv._id===form.invoice)||preselectedInvoice||null,
    [invoices,form.invoice,preselectedInvoice]
  );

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

  function handleInvoiceChange(invId){
    const inv=invoices.find(i=>i._id===invId);
    if(!inv){
      setField('invoice','');
      return;
    }
    setForm(prev=>({
      ...prev,
      invoice:inv._id,
      relatedService:inv.relatedService||prev.relatedService,
      relatedPurchase:inv.relatedPurchase||prev.relatedPurchase,
      provider:inv.provider||prev.provider,
      department:inv.department||prev.department,
      paymentAmount:String(inv.outstandingBalance||inv.totalAmount||''),
      dueDate:toDateInput(inv.dueDate)||prev.dueDate
    }));
    setFieldErrors({});
  }

  function handleServiceChange(svcId){
    const svc=services.find(s=>s._id===svcId);
    setForm(prev=>({
      ...prev,
      relatedService:svcId,
      ...(svc?{
        provider:prev.invoice?prev.provider:(svc.provider||prev.provider),
        department:prev.invoice?prev.department:(svc.department||prev.department),
        paymentAmount:prev.invoice?prev.paymentAmount:(prev.paymentAmount||String(svc.amount||''))
      }:{})
    }));
  }

  function handlePurchaseChange(prId){
    const pr=purchases.find(p=>p._id===prId);
    setForm(prev=>({
      ...prev,
      relatedPurchase:prId,
      ...(pr?{
        provider:prev.invoice?prev.provider:(pr.provider||prev.provider),
        department:prev.invoice?prev.department:(pr.department||prev.department),
        paymentAmount:prev.invoice?prev.paymentAmount:(prev.paymentAmount||String(pr.estimatedAmount||''))
      }:{})
    }));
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

  async function handleSubmit(e){
    e.preventDefault();
    setError('');
    const errs=validateForm(form,selectedInvoice);
    if(Object.keys(errs).length){
      setFieldErrors(errs);
      return;
    }

    setSaving(true);
    try{
      const res=await api.post('/payments',{
        invoice:form.invoice||null,
        relatedService:form.relatedService||null,
        relatedPurchase:form.relatedPurchase||null,
        provider:form.provider.trim(),
        department:form.department.trim(),
        paymentAmount:Number(form.paymentAmount),
        paymentDate:form.paymentDate,
        dueDate:form.dueDate,
        paymentMethod:form.paymentMethod,
        transactionReference:form.transactionReference.trim(),
        description:form.description.trim(),
        internalNotes:form.internalNotes.trim(),
        attachments:form.attachments
      });
      onSaved(res.data);
      onClose();
    }catch(err){
      const serverErrs=err.response?.data?.errors;
      if(serverErrs&&typeof serverErrs==='object') setFieldErrors(serverErrs);
      setError(err.response?.data?.message||'Could not create payment record');
    }finally{
      setSaving(false);
    }
  }

  const displayedInvoiceAmount=selectedInvoice
    ?formatINR(selectedInvoice.totalAmount)
    :(Number(form.paymentAmount)>0?formatINR(form.paymentAmount):'—');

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
            className="modal-card payment-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-form-title"
            onClick={e=>e.stopPropagation()}
            initial={{opacity:0,y:16,scale:0.98}}
            animate={{opacity:1,y:0,scale:1}}
            exit={{opacity:0,y:12,scale:0.98}}
            transition={{duration:0.2,ease:'easeInOut'}}
          >
            <div className="modal-head">
              <div>
                <h2 id="payment-form-title">Create Payment Record</h2>
                <p>Schedule a financial commitment linked to an invoice, subscription service, or approved purchase.</p>
              </div>
              <button type="button" className="icon-btn" onClick={onClose} aria-label="Close payment form">
                <X size={18}/>
              </button>
            </div>

            <div className="payment-workflow-note">
              <Info size={15}/>
              <span>
                New payment records are created as <strong>Pending</strong> (or Overdue if past due) and require separate authorized confirmation before balances are settled.
              </span>
            </div>

            {error&&<div className="feedback-banner error" role="alert"><span>{error}</span></div>}

            <form className="payment-form-body" onSubmit={handleSubmit} noValidate>
              <div className="form-section-card">
                <div className="form-section-title">
                  <Building2 size={15}/>
                  <h3>Section 1 — Payment Information</h3>
                </div>
                <div className="payment-form-grid">
                  <label>
                    <span>Linked Invoice (Optional)</span>
                    <select value={form.invoice} onChange={e=>handleInvoiceChange(e.target.value)}>
                      <option value="">No linked invoice (Direct / Standalone)</option>
                      {invoices.map(inv=>(
                        <option key={inv._id} value={inv._id}>
                          {inv.invoiceNumber} — {inv.provider} (Due: {formatINR(inv.outstandingBalance)})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    <span>Invoice Amount</span>
                    <input value={displayedInvoiceAmount} readOnly className="calculated-total-input"/>
                  </label>

                  <label>
                    <span>Related Service / Subscription</span>
                    <select value={form.relatedService} onChange={e=>handleServiceChange(e.target.value)}>
                      <option value="">None</option>
                      {services.map(s=>(
                        <option key={s._id} value={s._id}>{s.name} ({s.provider})</option>
                      ))}
                    </select>
                  </label>

                  <label>
                    <span>Related Purchase Request</span>
                    <select value={form.relatedPurchase} onChange={e=>handlePurchaseChange(e.target.value)}>
                      <option value="">None</option>
                      {purchases.map(p=>(
                        <option key={p._id} value={p._id}>
                          {p.requestId} — {p.title} ({formatINR(p.estimatedAmount)})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    <span>Provider / Vendor *</span>
                    <input
                      list="payment-provider-list"
                      value={form.provider}
                      onChange={e=>setField('provider',e.target.value)}
                      placeholder="e.g. Amazon Web Services"
                      aria-invalid={Boolean(fieldErrors.provider)}
                    />
                    <datalist id="payment-provider-list">
                      {providers.map(p=><option key={p} value={p}/>)}
                    </datalist>
                    {fieldErrors.provider&&<small className="field-error">{fieldErrors.provider}</small>}
                  </label>

                  <label>
                    <span>Department *</span>
                    <input
                      list="payment-dept-list"
                      value={form.department}
                      onChange={e=>setField('department',e.target.value)}
                      placeholder="e.g. Engineering"
                      aria-invalid={Boolean(fieldErrors.department)}
                    />
                    <datalist id="payment-dept-list">
                      {['Engineering','Operations','IT','Product','Finance','Human Resources','Security','Marketing'].map(d=>(
                        <option key={d} value={d}/>
                      ))}
                    </datalist>
                    {fieldErrors.department&&<small className="field-error">{fieldErrors.department}</small>}
                  </label>
                </div>
              </div>

              <div className="form-section-card">
                <div className="form-section-title">
                  <CreditCard size={15}/>
                  <h3>Section 2 — Transaction Details</h3>
                </div>
                <div className="payment-form-grid">
                  <label>
                    <span>Payment Amount (INR) *</span>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={form.paymentAmount}
                      onChange={e=>setField('paymentAmount',e.target.value)}
                      placeholder="0.00"
                      aria-invalid={Boolean(fieldErrors.paymentAmount)}
                    />
                    {fieldErrors.paymentAmount&&<small className="field-error">{fieldErrors.paymentAmount}</small>}
                  </label>

                  <label>
                    <span>Payment Method *</span>
                    <select
                      value={form.paymentMethod}
                      onChange={e=>setField('paymentMethod',e.target.value)}
                      aria-invalid={Boolean(fieldErrors.paymentMethod)}
                    >
                      {PAYMENT_METHODS.map(m=><option key={m} value={m}>{m}</option>)}
                    </select>
                    {fieldErrors.paymentMethod&&<small className="field-error">{fieldErrors.paymentMethod}</small>}
                  </label>

                  <label>
                    <span>Payment Date *</span>
                    <input
                      type="date"
                      value={form.paymentDate}
                      onChange={e=>setField('paymentDate',e.target.value)}
                      aria-invalid={Boolean(fieldErrors.paymentDate)}
                    />
                    {fieldErrors.paymentDate&&<small className="field-error">{fieldErrors.paymentDate}</small>}
                  </label>

                  <label>
                    <span>Due Date *</span>
                    <input
                      type="date"
                      value={form.dueDate}
                      onChange={e=>setField('dueDate',e.target.value)}
                      aria-invalid={Boolean(fieldErrors.dueDate)}
                    />
                    {fieldErrors.dueDate&&<small className="field-error">{fieldErrors.dueDate}</small>}
                  </label>

                  <label className="span-2">
                    <span>Transaction Reference</span>
                    <input
                      value={form.transactionReference}
                      onChange={e=>setField('transactionReference',e.target.value)}
                      placeholder="UTR / NEFT / UPI Ref / Card Authorization ID"
                    />
                  </label>
                </div>
              </div>

              <div className="form-section-card">
                <div className="form-section-title">
                  <Receipt size={15}/>
                  <h3>Section 3 — Additional Information</h3>
                </div>
                <div className="payment-form-grid">
                  <label className="span-2">
                    <span>Description</span>
                    <textarea
                      rows={2}
                      value={form.description}
                      onChange={e=>setField('description',e.target.value)}
                      placeholder="Billing period, milestone, or payment summary..."
                    />
                  </label>

                  <label className="span-2">
                    <span>Internal Notes</span>
                    <textarea
                      rows={2}
                      value={form.internalNotes}
                      onChange={e=>setField('internalNotes',e.target.value)}
                      placeholder="Finance reconciliation notes (visible internally)..."
                    />
                  </label>
                </div>

                <div className="attachments-builder">
                  <div className="attachments-head">
                    <b>Supporting Documents</b>
                    <span>Optional receipts, POs, or remittance advice</span>
                  </div>
                  <div className="attachment-input-row">
                    <input
                      value={docName}
                      onChange={e=>setDocName(e.target.value)}
                      placeholder="Document title (e.g. Remittance Receipt)"
                    />
                    <input
                      value={docUrl}
                      onChange={e=>setDocUrl(e.target.value)}
                      placeholder="URL (https://... or /docs/...)"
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
              </div>

              <div className="modal-footer">
                <button type="submit" className="primary-btn" disabled={saving}>
                  {saving?'Recording...':'Save Payment Record'}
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
