import {useEffect,useState} from 'react';
import {AnimatePresence,motion} from 'framer-motion';
import {
  X,
  Calendar,
  Building2,
  User,
  RefreshCw,
  CreditCard,
  ShieldCheck,
  CheckCircle2
} from 'lucide-react';
import api from '../../services/api';

function computeNextRenewalDate(currentDate,billingCycle){
  const base=currentDate&&!Number.isNaN(new Date(currentDate).getTime())?new Date(currentDate):new Date();
  const next=new Date(base);
  if(billingCycle==='Monthly') next.setMonth(next.getMonth()+1);
  else if(billingCycle==='Quarterly') next.setMonth(next.getMonth()+3);
  else if(billingCycle==='Yearly') next.setFullYear(next.getFullYear()+1);
  else next.setDate(next.getDate()+30);
  return next.toISOString().slice(0,10);
}

export function getRenewalBadgeInfo(item){
  if(item.status==='Cancelled') return {label:'Cancelled',cls:'neutral'};
  if(item.status==='Expired') return {label:'Expired',cls:'danger'};
  if(item.renewalDate){
    const now=new Date();
    const startToday=new Date(now.getFullYear(),now.getMonth(),now.getDate());
    const r=new Date(item.renewalDate);
    const rDay=new Date(r.getFullYear(),r.getMonth(),r.getDate());
    const diffDays=Math.round((rDay.getTime()-startToday.getTime())/(1000*60*60*24));
    if(diffDays<0) return {label:'Expired',cls:'danger'};
    if(diffDays===0) return {label:'Due Today',cls:'due'};
    if(diffDays<=14) return {label:'Due Soon',cls:'due'};
  }
  return {label:'Upcoming',cls:'upcoming'};
}

export function formatRenewalDate(val){
  if(!val) return '—';
  const d=new Date(val);
  if(Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
}

export function formatINR(val){
  return `₹${Math.round(Number(val||0)).toLocaleString('en-IN')}`;
}

export default function RenewalDetailModal({item,canManage,onClose,onUpdated}){
  const [nextDate,setNextDate]=useState('');
  const [status,setStatus]=useState('Active');
  const [autoRenew,setAutoRenew]=useState(false);
  const [notes,setNotes]=useState('');
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');

  useEffect(()=>{
    if(!item) return;
    setNextDate(computeNextRenewalDate(item.renewalDate,item.billingCycle));
    setStatus(item.status||'Active');
    setAutoRenew(Boolean(item.autoRenew));
    setNotes(item.notes||'');
    setError('');
  },[item]);

  useEffect(()=>{
    if(!item) return;
    const onKeyDown=e=>{
      if(e.key==='Escape') onClose();
    };
    window.addEventListener('keydown',onKeyDown);
    return ()=>window.removeEventListener('keydown',onKeyDown);
  },[item,onClose]);

  const badge=item?getRenewalBadgeInfo(item):null;
  const ownerLabel=item?.owner?.name?`${item.owner.name}${item.owner.role?` (${item.owner.role})`:''}`:'Unassigned';

  async function handleQuickRenew(e){
    e.preventDefault();
    if(!nextDate){
      setError('Please select the next renewal date.');
      return;
    }
    setSaving(true);
    setError('');
    try{
      const res=await api.patch(`/renewals/${item._id}`,{
        renewalDate:nextDate,
        status:'Active',
        autoRenew,
        notes
      });
      onUpdated(res.data);
      onClose();
    }catch(err){
      setError(err.response?.data?.message||'Could not update renewal');
    }finally{
      setSaving(false);
    }
  }

  async function handleSaveSettings(){
    setSaving(true);
    setError('');
    try{
      const res=await api.patch(`/renewals/${item._id}`,{
        status,
        autoRenew,
        notes
      });
      onUpdated(res.data);
      onClose();
    }catch(err){
      setError(err.response?.data?.message||'Could not save changes');
    }finally{
      setSaving(false);
    }
  }

  return (
    <AnimatePresence>
      {item&&(
        <motion.div
          className="renewal-modal-backdrop"
          onClick={onClose}
          role="presentation"
          initial={{opacity:0}}
          animate={{opacity:1}}
          exit={{opacity:0}}
          transition={{duration:0.18}}
        >
          <motion.div
            className="renewal-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="renewal-modal-title"
            onClick={e=>e.stopPropagation()}
            initial={{opacity:0,y:16,scale:0.98}}
            animate={{opacity:1,y:0,scale:1}}
            exit={{opacity:0,y:12,scale:0.98}}
            transition={{duration:0.2,ease:'easeInOut'}}
          >
          <div className="renewal-modal-head">
            <div>
              <span className={`status ${badge.cls}`}>{badge.label}</span>
              <h2 id="renewal-modal-title">{item.name}</h2>
              <p>{item.provider} • {item.category||'Other'}</p>
            </div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close renewal details">
              <X size={18}/>
            </button>
          </div>

          <div className="renewal-detail-grid">
            <div className="detail-box">
              <span><Building2 size={13}/> Department</span>
              <strong>{item.department||'Unassigned'}</strong>
            </div>
            <div className="detail-box">
              <span><CreditCard size={13}/> Subscription Plan</span>
              <strong>{item.plan||'—'}</strong>
            </div>
            <div className="detail-box">
              <span><RefreshCw size={13}/> Billing Cycle</span>
              <strong>{item.billingCycle||'Yearly'}</strong>
            </div>
            <div className="detail-box">
              <span><Calendar size={13}/> Renewal Date</span>
              <strong>{formatRenewalDate(item.renewalDate)}</strong>
            </div>
            <div className="detail-box">
              <span><CreditCard size={13}/> Renewal Amount</span>
              <strong className="gold-text">{formatINR(item.amount)}</strong>
            </div>
            <div className="detail-box">
              <span><User size={13}/> Assigned Owner</span>
              <strong>{ownerLabel}</strong>
            </div>
            <div className="detail-box">
              <span><ShieldCheck size={13}/> Auto-Renewal Status</span>
              <strong>{item.autoRenew?'Enabled (Auto-Renew)':'Manual Renewal'}</strong>
            </div>
            <div className="detail-box">
              <span><CheckCircle2 size={13}/> Database Status</span>
              <strong>{item.status||'Active'}</strong>
            </div>
          </div>

          {error&&<p className="error-text">{error}</p>}

          {canManage?(
            <form className="renewal-modal-actions" onSubmit={handleQuickRenew}>
              <h3>Renewal Actions</h3>
              <div className="renewal-action-grid">
                <label>
                  <span>Next Renewal Date</span>
                  <input type="date" value={nextDate} onChange={e=>setNextDate(e.target.value)}/>
                </label>
                <label>
                  <span>Status</span>
                  <select value={status} onChange={e=>setStatus(e.target.value)}>
                    {['Active','Upcoming','Expired','Cancelled'].map(s=>(
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label className="renewal-notes-input">
                  <span>Notes</span>
                  <input
                    value={notes}
                    onChange={e=>setNotes(e.target.value)}
                    placeholder="Renewal confirmation or vendor reference..."
                  />
                </label>
              </div>

              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={autoRenew}
                  onChange={e=>setAutoRenew(e.target.checked)}
                />
                <span>Auto-renewal enabled</span>
              </label>

              <div className="renewal-modal-footer">
                <button type="submit" className="primary-btn" disabled={saving}>
                  <RefreshCw size={14}/> {saving?'Saving...':'Mark Renewed & Advance Date'}
                </button>
                <button type="button" className="ghost-btn" onClick={handleSaveSettings} disabled={saving}>
                  Save Status / Auto-Renew
                </button>
                <button type="button" className="ghost-btn" onClick={onClose} disabled={saving}>
                  Close
                </button>
              </div>
            </form>
          ):(
            <div className="renewal-modal-footer">
              <button type="button" className="ghost-btn" onClick={onClose}>
                Close
              </button>
            </div>
          )}
        </motion.div>
      </motion.div>
      )}
    </AnimatePresence>
  );
}
