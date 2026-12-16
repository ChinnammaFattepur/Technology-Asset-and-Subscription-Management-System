import {useEffect,useMemo,useState} from 'react';
import {AnimatePresence,motion} from 'framer-motion';
import {X,Plus,Trash2,FilePlus2} from 'lucide-react';
import api from '../../services/api';
import {formatINR,toDateInput} from './paymentHelpers';

const EMPTY_ITEM={description:'',quantity:'1',unitPrice:''};

export default function InvoiceFormModal({
  open,
  editingInvoice=null,
  lookups,
  onClose,
  onSaved
}){
  const [provider,setProvider]=useState('');
  const [department,setDepartment]=useState('Engineering');
  const [relatedService,setRelatedService]=useState('');
  const [relatedPurchase,setRelatedPurchase]=useState('');
  const [invoiceDate,setInvoiceDate]=useState('');
  const [dueDate,setDueDate]=useState('');
  const [taxRate,setTaxRate]=useState('0');
  const [paymentTerms,setPaymentTerms]=useState('');
  const [description,setDescription]=useState('');
  const [notes,setNotes]=useState('');
  const [providerDetails,setProviderDetails]=useState({address:'',contactName:'',email:'',phone:''});
  const [items,setItems]=useState([{...EMPTY_ITEM}]);
  const [fieldErrors,setFieldErrors]=useState({});
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');

  const services=lookups?.services||[];
  const purchases=lookups?.purchases||[];
  const providers=lookups?.providers||[];

  useEffect(()=>{
    if(!open) return;
    const today=new Date().toISOString().slice(0,10);
    const defaultDue=new Date(Date.now()+15*86400000).toISOString().slice(0,10);
    if(editingInvoice){
      setProvider(editingInvoice.provider||'');
      setDepartment(editingInvoice.department||'Engineering');
      setRelatedService(editingInvoice.relatedService?._id||editingInvoice.relatedService||'');
      setRelatedPurchase(editingInvoice.relatedPurchase?._id||editingInvoice.relatedPurchase||'');
      setInvoiceDate(toDateInput(editingInvoice.invoiceDate)||today);
      setDueDate(toDateInput(editingInvoice.dueDate)||defaultDue);
      setTaxRate(String(editingInvoice.taxRate??0));
      setPaymentTerms(editingInvoice.paymentTerms||'');
      setDescription(editingInvoice.description||'');
      setNotes(editingInvoice.notes||'');
      setProviderDetails({
        address:editingInvoice.providerDetails?.address||'',
        contactName:editingInvoice.providerDetails?.contactName||'',
        email:editingInvoice.providerDetails?.email||'',
        phone:editingInvoice.providerDetails?.phone||''
      });
      setItems(
        editingInvoice.items?.length
          ?editingInvoice.items.map(it=>({
              description:it.description||'',
              quantity:String(it.quantity||1),
              unitPrice:String(it.unitPrice??'')
            }))
          :[{...EMPTY_ITEM}]
      );
    }else{
      setProvider('');
      setDepartment('Engineering');
      setRelatedService('');
      setRelatedPurchase('');
      setInvoiceDate(today);
      setDueDate(defaultDue);
      setTaxRate('0');
      setPaymentTerms('');
      setDescription('');
      setNotes('');
      setProviderDetails({address:'',contactName:'',email:'',phone:''});
      setItems([{...EMPTY_ITEM}]);
    }
    setFieldErrors({});
    setError('');
  },[open,editingInvoice]);

  useEffect(()=>{
    if(!open) return;
    const onEscape=e=>{if(e.key==='Escape') onClose();};
    window.addEventListener('keydown',onEscape);
    return ()=>window.removeEventListener('keydown',onEscape);
  },[open,onClose]);

  const totals=useMemo(()=>{
    const subtotal=items.reduce((sum,it)=>{
      const q=Number(it.quantity);
      const p=Number(it.unitPrice);
      if(!Number.isFinite(q)||!Number.isFinite(p)||q<1||p<0) return sum;
      return sum+Math.round(q*p*100)/100;
    },0);
    const rate=Number(taxRate);
    const safeRate=Number.isFinite(rate)&&rate>=0&&rate<=100?rate:0;
    const taxAmount=Math.round(subtotal*(safeRate/100)*100)/100;
    const total=Math.round((subtotal+taxAmount)*100)/100;
    return {subtotal,taxAmount,total};
  },[items,taxRate]);

  function handleServicePick(svcId){
    setRelatedService(svcId);
    const svc=services.find(s=>s._id===svcId);
    if(svc){
      if(!provider) setProvider(svc.provider||'');
      setDepartment(svc.department||department);
      if(items.length===1&&!items[0].description){
        setItems([{
          description:`${svc.name} (${svc.billingCycle||'Subscription'})`,
          quantity:'1',
          unitPrice:String(svc.amount||0)
        }]);
      }
    }
  }

  function handlePurchasePick(prId){
    setRelatedPurchase(prId);
    const pr=purchases.find(p=>p._id===prId);
    if(pr){
      if(!provider) setProvider(pr.provider||'');
      setDepartment(pr.department||department);
      if(items.length===1&&!items[0].description){
        setItems([{
          description:pr.itemName||pr.title,
          quantity:String(pr.quantity||1),
          unitPrice:String(pr.unitPrice||0)
        }]);
      }
    }
  }

  function updateItem(idx,key,val){
    setItems(prev=>prev.map((it,i)=>i===idx?{...it,[key]:val}:it));
    if(fieldErrors.items){
      setFieldErrors(prev=>{
        const next={...prev};
        delete next.items;
        return next;
      });
    }
  }

  function addItem(){
    setItems(prev=>[...prev,{...EMPTY_ITEM}]);
  }

  function removeItem(idx){
    if(items.length<=1) return;
    setItems(prev=>prev.filter((_,i)=>i!==idx));
  }

  async function handleSubmit(e){
    e.preventDefault();
    setError('');
    const errs={};
    if(provider.trim().length<2) errs.provider='Provider name must be at least 2 characters.';
    if(!department.trim()) errs.department='Department is required.';
    if(!invoiceDate) errs.invoiceDate='Invoice date is required.';
    if(!dueDate) errs.dueDate='Due date is required.';
    else if(invoiceDate&&dueDate<invoiceDate) errs.dueDate='Due date cannot be earlier than invoice date.';

    const parsedTax=Number(taxRate===''?0:taxRate);
    if(!Number.isFinite(parsedTax)||parsedTax<0||parsedTax>100){
      errs.taxRate='Tax rate must be between 0% and 100%.';
    }

    for(let i=0;i<items.length;i++){
      const it=items[i];
      const q=Number(it.quantity);
      const p=Number(it.unitPrice);
      if(it.description.trim().length<2){
        errs.items=`Item #${i+1} description must be at least 2 characters.`;
        break;
      }
      if(!Number.isFinite(q)||q<1||!Number.isInteger(q)){
        errs.items=`Item #${i+1} quantity must be a whole number of at least 1.`;
        break;
      }
      if(!Number.isFinite(p)||p<0){
        errs.items=`Item #${i+1} unit price must be 0 or greater.`;
        break;
      }
    }

    if(Object.keys(errs).length){
      setFieldErrors(errs);
      return;
    }

    setSaving(true);
    try{
      const payload={
        provider:provider.trim(),
        department:department.trim(),
        relatedService:relatedService||null,
        relatedPurchase:relatedPurchase||null,
        invoiceDate,
        dueDate,
        taxRate:parsedTax,
        paymentTerms:paymentTerms.trim(),
        description:description.trim(),
        notes:notes.trim(),
        providerDetails,
        items:items.map(it=>({
          description:it.description.trim(),
          quantity:Number(it.quantity),
          unitPrice:Number(it.unitPrice)
        }))
      };

      let saved;
      if(editingInvoice){
        const r=await api.patch(`/payments/invoices/${editingInvoice._id}`,payload);
        saved=r.data;
      }else{
        const r=await api.post('/payments/invoices',payload);
        saved=r.data;
      }
      onSaved(saved,Boolean(editingInvoice));
      onClose();
    }catch(err){
      const serverErrs=err.response?.data?.errors;
      if(serverErrs&&typeof serverErrs==='object') setFieldErrors(serverErrs);
      setError(err.response?.data?.message||'Could not save invoice');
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
            className="modal-card payment-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="invoice-form-title"
            onClick={e=>e.stopPropagation()}
            initial={{opacity:0,y:16,scale:0.98}}
            animate={{opacity:1,y:0,scale:1}}
            exit={{opacity:0,y:12,scale:0.98}}
            transition={{duration:0.2,ease:'easeInOut'}}
          >
            <div className="modal-head">
              <div>
                <h2 id="invoice-form-title">
                  {editingInvoice?`Edit Invoice (${editingInvoice.invoiceNumber})`:'Generate Invoice'}
                </h2>
                <p>Create an itemized enterprise billing document with server-verified totals.</p>
              </div>
              <button type="button" className="icon-btn" onClick={onClose} aria-label="Close invoice form">
                <X size={18}/>
              </button>
            </div>

            {error&&<div className="feedback-banner error" role="alert"><span>{error}</span></div>}

            <form className="payment-form-body" onSubmit={handleSubmit} noValidate>
              <div className="payment-form-grid">
                <label>
                  <span>Related Service (Optional)</span>
                  <select value={relatedService} onChange={e=>handleServicePick(e.target.value)} disabled={Boolean(editingInvoice)}>
                    <option value="">None</option>
                    {services.map(s=><option key={s._id} value={s._id}>{s.name} ({s.provider})</option>)}
                  </select>
                </label>

                <label>
                  <span>Related Purchase Request (Optional)</span>
                  <select value={relatedPurchase} onChange={e=>handlePurchasePick(e.target.value)} disabled={Boolean(editingInvoice)}>
                    <option value="">None</option>
                    {purchases.map(p=><option key={p._id} value={p._id}>{p.requestId} — {p.title}</option>)}
                  </select>
                </label>

                <label>
                  <span>Provider / Vendor *</span>
                  <input
                    list="invoice-provider-list"
                    value={provider}
                    onChange={e=>setProvider(e.target.value)}
                    placeholder="e.g. Figma Inc."
                    aria-invalid={Boolean(fieldErrors.provider)}
                  />
                  <datalist id="invoice-provider-list">
                    {providers.map(p=><option key={p} value={p}/>)}
                  </datalist>
                  {fieldErrors.provider&&<small className="field-error">{fieldErrors.provider}</small>}
                </label>

                <label>
                  <span>Department *</span>
                  <input
                    list="invoice-dept-list"
                    value={department}
                    onChange={e=>setDepartment(e.target.value)}
                    placeholder="e.g. Product"
                    aria-invalid={Boolean(fieldErrors.department)}
                  />
                  <datalist id="invoice-dept-list">
                    {['Engineering','Operations','IT','Product','Finance','Human Resources','Security','Marketing'].map(d=>(
                      <option key={d} value={d}/>
                    ))}
                  </datalist>
                  {fieldErrors.department&&<small className="field-error">{fieldErrors.department}</small>}
                </label>

                <label>
                  <span>Invoice Date *</span>
                  <input
                    type="date"
                    value={invoiceDate}
                    onChange={e=>setInvoiceDate(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.invoiceDate)}
                  />
                  {fieldErrors.invoiceDate&&<small className="field-error">{fieldErrors.invoiceDate}</small>}
                </label>

                <label>
                  <span>Due Date *</span>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={e=>setDueDate(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.dueDate)}
                  />
                  {fieldErrors.dueDate&&<small className="field-error">{fieldErrors.dueDate}</small>}
                </label>

                <label>
                  <span>Provider Contact Email</span>
                  <input
                    value={providerDetails.email}
                    onChange={e=>setProviderDetails(p=>({...p,email:e.target.value}))}
                    placeholder="billing@vendor.com"
                  />
                </label>

                <label>
                  <span>Provider Address</span>
                  <input
                    value={providerDetails.address}
                    onChange={e=>setProviderDetails(p=>({...p,address:e.target.value}))}
                    placeholder="Vendor billing address"
                  />
                </label>

                <label className="span-2">
                  <span>Billing Description</span>
                  <input
                    value={description}
                    onChange={e=>setDescription(e.target.value)}
                    placeholder="Annual subscription renewal or hardware procurement"
                  />
                </label>
              </div>

              <div className="invoice-items-editor">
                <div className="attachments-head">
                  <b>Invoice Line Items *</b>
                  <button type="button" className="ghost-btn compact" onClick={addItem}>
                    <Plus size={14}/> Add Line Item
                  </button>
                </div>

                <div className="invoice-item-rows">
                  {items.map((it,idx)=>{
                    const lineSub=(Number(it.quantity)||0)*(Number(it.unitPrice)||0);
                    return (
                      <div className="invoice-item-row" key={idx}>
                        <input
                          value={it.description}
                          onChange={e=>updateItem(idx,'description',e.target.value)}
                          placeholder="Item description"
                          aria-label={`Item ${idx+1} description`}
                        />
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={it.quantity}
                          onChange={e=>updateItem(idx,'quantity',e.target.value)}
                          placeholder="Qty"
                          aria-label={`Item ${idx+1} quantity`}
                        />
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={it.unitPrice}
                          onChange={e=>updateItem(idx,'unitPrice',e.target.value)}
                          placeholder="Unit price"
                          aria-label={`Item ${idx+1} unit price`}
                        />
                        <span className="line-subtotal">{formatINR(lineSub)}</span>
                        <button
                          type="button"
                          className="action-btn danger"
                          onClick={()=>removeItem(idx)}
                          disabled={items.length<=1}
                          aria-label={`Remove item ${idx+1}`}
                        >
                          <Trash2 size={13}/>
                        </button>
                      </div>
                    );
                  })}
                </div>
                {fieldErrors.items&&<small className="field-error">{fieldErrors.items}</small>}
              </div>

              <div className="payment-form-grid">
                <label>
                  <span>Configured Tax Rate (%)</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={taxRate}
                    onChange={e=>setTaxRate(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.taxRate)}
                  />
                  {fieldErrors.taxRate&&<small className="field-error">{fieldErrors.taxRate}</small>}
                </label>

                <label>
                  <span>Payment Terms</span>
                  <input
                    value={paymentTerms}
                    onChange={e=>setPaymentTerms(e.target.value)}
                    placeholder="e.g. Net 15 Days"
                  />
                </label>

                <label className="span-2">
                  <span>Notes</span>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={e=>setNotes(e.target.value)}
                    placeholder="Optional invoice notes or PO instructions..."
                  />
                </label>
              </div>

              <div className="invoice-live-totals">
                <div><span>Subtotal</span><strong>{formatINR(totals.subtotal)}</strong></div>
                {totals.taxAmount>0&&<div><span>Tax ({taxRate}%)</span><strong>{formatINR(totals.taxAmount)}</strong></div>}
                <div className="total-line"><span>Total Invoice Amount</span><strong className="gold-text">{formatINR(totals.total)}</strong></div>
              </div>

              <div className="modal-footer">
                <button type="submit" className="primary-btn" disabled={saving}>
                  <FilePlus2 size={15}/> {saving?'Saving...':editingInvoice?'Save Invoice Changes':'Generate Invoice'}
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
