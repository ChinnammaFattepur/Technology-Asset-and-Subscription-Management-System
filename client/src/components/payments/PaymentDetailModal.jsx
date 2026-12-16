import {useEffect,useState} from 'react';
import {AnimatePresence,motion} from 'framer-motion';
import {
  X,
  CheckCircle2,
  Clock,
  XCircle,
  RotateCcw,
  Ban,
  AlertTriangle,
  FileText,
  ExternalLink
} from 'lucide-react';
import api from '../../services/api';
import {
  formatDateTime,
  formatINR,
  formatShortDate,
  getPaymentBadgeClass,
  isRecordOverdue,
  PAYMENT_METHODS
} from './paymentHelpers';

export default function PaymentDetailModal({
  paymentId,
  user,
  onClose,
  onUpdated,
  onOpenInvoice
}){
  const [payment,setPayment]=useState(null);
  const [invoice,setInvoice]=useState(null);
  const [transactions,setTransactions]=useState([]);
  const [loading,setLoading]=useState(false);

  const [confirmMode,setConfirmMode]=useState(false);
  const [confirmForm,setConfirmForm]=useState({
    amount:'',
    paymentMethod:'Bank Transfer',
    transactionReference:'',
    paymentDate:'',
    notes:''
  });

  const [statusNotes,setStatusNotes]=useState('');
  const [pendingStatusAction,setPendingStatusAction]=useState(null);
  const [acting,setActing]=useState(false);
  const [error,setError]=useState('');

  const canManage=['Super Admin','Manager'].includes(user?.role);
  const isSuperAdmin=user?.role==='Super Admin';

  useEffect(()=>{
    if(!paymentId) return;
    let active=true;
    setLoading(true);
    setError('');
    setConfirmMode(false);
    setPendingStatusAction(null);
    setStatusNotes('');
    api.get(`/payments/${paymentId}`)
      .then(r=>{
        if(!active) return;
        const pay=r.data.payment;
        setPayment(pay);
        setInvoice(r.data.invoice||null);
        setTransactions(r.data.transactions||[]);
        setConfirmForm({
          amount:String(pay?.outstandingBalance||''),
          paymentMethod:pay?.paymentMethod||'Bank Transfer',
          transactionReference:pay?.transactionReference||'',
          paymentDate:new Date().toISOString().slice(0,10),
          notes:''
        });
      })
      .catch(err=>{
        if(active) setError(err.response?.data?.message||'Unable to load payment details');
      })
      .finally(()=>{
        if(active) setLoading(false);
      });
    return ()=>{active=false};
  },[paymentId]);

  useEffect(()=>{
    if(!paymentId) return;
    const onEscape=e=>{if(e.key==='Escape') onClose();};
    window.addEventListener('keydown',onEscape);
    return ()=>window.removeEventListener('keydown',onEscape);
  },[paymentId,onClose]);

  async function handleConfirmSubmit(e){
    e.preventDefault();
    if(!payment) return;
    setError('');
    const amt=Number(confirmForm.amount);
    if(!Number.isFinite(amt)||amt<=0){
      setError('Confirmation amount must be greater than 0.');
      return;
    }
    if(amt>Number(payment.outstandingBalance||0)){
      setError(`Amount cannot exceed outstanding balance (${formatINR(payment.outstandingBalance)}).`);
      return;
    }

    setActing(true);
    try{
      await api.post(`/payments/${payment._id}/confirm`,{
        amount:amt,
        paymentMethod:confirmForm.paymentMethod,
        transactionReference:confirmForm.transactionReference.trim(),
        paymentDate:confirmForm.paymentDate,
        notes:confirmForm.notes.trim()
      });
      onUpdated('Payment confirmation recorded.');
      onClose();
    }catch(err){
      setError(err.response?.data?.message||'Unable to confirm payment');
    }finally{
      setActing(false);
    }
  }

  async function runStatusTransition(targetStatus){
    if(!payment) return;
    setError('');
    if(['Failed','Cancelled','Refunded'].includes(targetStatus)&&statusNotes.trim().length<3){
      setError('Please enter a reason (at least 3 characters) before submitting.');
      return;
    }
    setActing(true);
    try{
      await api.post(`/payments/${payment._id}/status`,{
        status:targetStatus,
        notes:statusNotes.trim()
      });
      onUpdated(`Payment updated to ${targetStatus}.`);
      onClose();
    }catch(err){
      setError(err.response?.data?.message||'Status transition failed');
      setPendingStatusAction(null);
    }finally{
      setActing(false);
    }
  }

  const overdue=payment?isRecordOverdue(payment):false;
  const totalForProgress=Number(payment?.paymentAmount||0);
  const paidForProgress=Number(payment?.amountPaid||0);
  const progressPct=totalForProgress>0
    ?Math.min(100,Math.round((paidForProgress/totalForProgress)*100))
    :0;

  const canConfirm=canManage&&payment&&!['Paid','Cancelled','Refunded'].includes(payment.status)&&Number(payment.outstandingBalance||0)>0;
  const canProcess=canManage&&payment&&['Pending','Overdue','Failed'].includes(payment.status);
  const canFailOrCancel=canManage&&payment&&['Pending','Overdue','Processing'].includes(payment.status);
  const canRefund=isSuperAdmin&&payment&&['Paid','Partially Paid'].includes(payment.status);

  return (
    <AnimatePresence>
      {paymentId&&(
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
            className="modal-card payment-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-detail-title"
            onClick={e=>e.stopPropagation()}
            initial={{opacity:0,y:16,scale:0.98}}
            animate={{opacity:1,y:0,scale:1}}
            exit={{opacity:0,y:12,scale:0.98}}
            transition={{duration:0.2,ease:'easeInOut'}}
          >
            <div className="modal-head">
              <div>
                {payment&&(
                  <div className="detail-badges">
                    <span className="request-id-pill">{payment.paymentId}</span>
                    <span className={`status ${getPaymentBadgeClass(payment.status)}`}>{payment.status}</span>
                    {overdue&&payment.status!=='Overdue'&&<span className="overdue-tag">Overdue</span>}
                  </div>
                )}
                <h2 id="payment-detail-title">{payment?.provider||'Payment Details'}</h2>
                {payment&&(
                  <p>
                    {payment.department} • {payment.paymentMethod}
                    {payment.invoiceNumber?` • ${payment.invoiceNumber}`:''}
                  </p>
                )}
              </div>
              <button type="button" className="icon-btn" onClick={onClose} aria-label="Close payment details">
                <X size={18}/>
              </button>
            </div>

            {loading?(
              <div className="empty-chart">Loading payment record and transaction timeline...</div>
            ):payment?(
              <>
                <div className="payment-summary-strip">
                  <div className="summary-metric">
                    <span>Payment Amount</span>
                    <strong>{formatINR(payment.paymentAmount)}</strong>
                  </div>
                  <div className="summary-metric">
                    <span>Amount Paid</span>
                    <strong className="success-text">{formatINR(payment.amountPaid)}</strong>
                  </div>
                  <div className="summary-metric">
                    <span>Outstanding Balance</span>
                    <strong className={Number(payment.outstandingBalance)>0?'gold-text':'success-text'}>
                      {formatINR(payment.outstandingBalance)}
                    </strong>
                  </div>
                </div>

                <div className="payment-progress-card">
                  <div className="progress-head">
                    <b>Payment Progress</b>
                    <span>{progressPct}% Settled</span>
                  </div>
                  <div className="progress-track" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
                    <div className="progress-fill" style={{width:`${progressPct}%`}}/>
                  </div>
                  <div className="progress-meta-grid">
                    <div>
                      <span>Original Invoice Amount</span>
                      <strong>{formatINR(invoice?.totalAmount??payment.invoiceAmount)}</strong>
                    </div>
                    <div>
                      <span>Total Confirmed Amount</span>
                      <strong>{formatINR(invoice?.amountPaid??payment.amountPaid)}</strong>
                    </div>
                    <div>
                      <span>Remaining Balance</span>
                      <strong>{formatINR(invoice?.outstandingBalance??payment.outstandingBalance)}</strong>
                    </div>
                  </div>
                </div>

                <div className="payment-detail-sections">
                  <div className="detail-section-box">
                    <h3>Billing Information</h3>
                    <div className="renewal-detail-grid">
                      <div className="detail-box">
                        <span>Provider</span>
                        <strong>{payment.provider}</strong>
                      </div>
                      <div className="detail-box">
                        <span>Department</span>
                        <strong>{payment.department}</strong>
                      </div>
                      <div className="detail-box">
                        <span>Related Service</span>
                        <strong>{payment.relatedServiceName||payment.relatedService?.name||'—'}</strong>
                      </div>
                      <div className="detail-box">
                        <span>Related Purchase Request</span>
                        <strong>{payment.relatedPurchaseCode||payment.relatedPurchase?.requestId||'—'}</strong>
                      </div>
                      <div className="detail-box">
                        <span>Invoice Number</span>
                        <div className="inline-link-row">
                          <strong>{payment.invoiceNumber||'Standalone'}</strong>
                          {invoice&&onOpenInvoice&&(
                            <button
                              type="button"
                              className="link-action-btn"
                              onClick={()=>{
                                onClose();
                                onOpenInvoice(invoice._id);
                              }}
                            >
                              View Invoice
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="detail-box">
                        <span>Invoice / Due Dates</span>
                        <strong>
                          {invoice?`${formatShortDate(invoice.invoiceDate)} → `:'Due '}
                          {formatShortDate(payment.dueDate)}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="detail-section-box">
                    <h3>Transaction Information</h3>
                    <div className="renewal-detail-grid">
                      <div className="detail-box">
                        <span>Payment Method</span>
                        <strong>{payment.paymentMethod}</strong>
                      </div>
                      <div className="detail-box">
                        <span>Transaction Reference</span>
                        <strong>{payment.transactionReference||'—'}</strong>
                      </div>
                      <div className="detail-box">
                        <span>Payment Date</span>
                        <strong>{formatShortDate(payment.paymentDate)}</strong>
                      </div>
                      <div className="detail-box">
                        <span>Recorded By</span>
                        <strong>{payment.recordedByName}</strong>
                      </div>
                      {payment.confirmedByName&&(
                        <div className="detail-box">
                          <span>Last Confirmed By</span>
                          <strong>{payment.confirmedByName} • {formatDateTime(payment.confirmedAt)}</strong>
                        </div>
                      )}
                      {(payment.description||payment.internalNotes)&&(
                        <div className="detail-box span-2-box">
                          <span>Notes & Description</span>
                          <strong>{payment.internalNotes||payment.description}</strong>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {payment.attachments?.length>0&&(
                  <div className="detail-attachments">
                    <span>Supporting Documents ({payment.attachments.length})</span>
                    <div className="attachment-chips">
                      {payment.attachments.map((att,i)=>(
                        <div className="attachment-chip" key={`${att.name}-${i}`}>
                          <FileText size={13}/>
                          <span>{att.name}</span>
                          {att.url&&(
                            <a href={att.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${att.name}`}>
                              <ExternalLink size={12}/>
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="approval-history-box">
                  <b>Transaction History</b>
                  {transactions.length?(
                    <div className="history-timeline">
                      {transactions.map(tx=>(
                        <div className="history-item" key={tx._id}>
                          <div className="history-dot"/>
                          <div className="history-content">
                            <div className="history-row-top">
                              <div className="tx-title-row">
                                <b>{tx.actionType}</b>
                                <span className={`status ${getPaymentBadgeClass(tx.status)}`}>{tx.status}</span>
                              </div>
                              <span>{formatDateTime(tx.transactionDate)}</span>
                            </div>
                            <small>
                              {tx.transactionId} • {formatINR(tx.amount)} via {tx.paymentMethod}
                              {tx.transactionReference?` • Ref: ${tx.transactionReference}`:''}
                              {` • By ${tx.recordedByName}`}
                            </small>
                            {tx.notes&&<p>{tx.notes}</p>}
                          </div>
                        </div>
                      ))}
                    </div>
                  ):(
                    <p className="history-empty">No transactions logged yet.</p>
                  )}
                </div>

                {error&&<div className="feedback-banner error" role="alert"><span>{error}</span></div>}

                {canManage&&(canConfirm||canProcess||canFailOrCancel||canRefund)&&(
                  <div className="detail-action-panel">
                    {confirmMode&&(
                      <form className="confirm-payment-box" onSubmit={handleConfirmSubmit}>
                        <div className="confirm-payment-head">
                          <b>Confirm Payment Receipt</b>
                          <button type="button" className="ghost-btn compact" onClick={()=>setConfirmMode(false)}>
                            Cancel
                          </button>
                        </div>
                        <div className="payment-form-grid">
                          <label>
                            <span>Confirmed Amount (INR) *</span>
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              max={payment.outstandingBalance}
                              value={confirmForm.amount}
                              onChange={e=>setConfirmForm(p=>({...p,amount:e.target.value}))}
                            />
                          </label>
                          <label>
                            <span>Payment Method</span>
                            <select
                              value={confirmForm.paymentMethod}
                              onChange={e=>setConfirmForm(p=>({...p,paymentMethod:e.target.value}))}
                            >
                              {PAYMENT_METHODS.map(m=><option key={m} value={m}>{m}</option>)}
                            </select>
                          </label>
                          <label>
                            <span>Transaction Reference</span>
                            <input
                              value={confirmForm.transactionReference}
                              onChange={e=>setConfirmForm(p=>({...p,transactionReference:e.target.value}))}
                              placeholder="UTR / Bank reference"
                            />
                          </label>
                          <label>
                            <span>Confirmation Date</span>
                            <input
                              type="date"
                              value={confirmForm.paymentDate}
                              onChange={e=>setConfirmForm(p=>({...p,paymentDate:e.target.value}))}
                            />
                          </label>
                          <label className="span-2">
                            <span>Confirmation Notes</span>
                            <input
                              value={confirmForm.notes}
                              onChange={e=>setConfirmForm(p=>({...p,notes:e.target.value}))}
                              placeholder="Optional confirmation or partial settlement notes..."
                            />
                          </label>
                        </div>
                        <div className="confirm-actions">
                          <button type="submit" className="primary-btn" disabled={acting}>
                            <CheckCircle2 size={15}/> {acting?'Confirming...':'Confirm & Record Transaction'}
                          </button>
                        </div>
                      </form>
                    )}

                    {pendingStatusAction&&(
                      <div className="confirm-submit-box" role="alertdialog" aria-label="Confirm payment status update">
                        <div className="confirm-copy">
                          <AlertTriangle size={18}/>
                          <div>
                            <b>Confirm Status Change: {pendingStatusAction}</b>
                            <p>Update {payment.paymentId} to {pendingStatusAction}?</p>
                          </div>
                        </div>
                        <div className="confirm-actions">
                          <button
                            type="button"
                            className="danger-btn"
                            disabled={acting}
                            onClick={()=>runStatusTransition(pendingStatusAction)}
                          >
                            {acting?'Updating...':`Confirm ${pendingStatusAction}`}
                          </button>
                          <button type="button" className="ghost-btn" disabled={acting} onClick={()=>setPendingStatusAction(null)}>
                            Back
                          </button>
                        </div>
                      </div>
                    )}

                    {(canFailOrCancel||canRefund)&&(
                      <label className="comment-input-label">
                        <span>Action Reason / Notes (required for Failed, Cancelled, or Refunded)</span>
                        <textarea
                          rows={2}
                          value={statusNotes}
                          onChange={e=>setStatusNotes(e.target.value)}
                          placeholder="Enter status update remarks..."
                        />
                      </label>
                    )}

                    <div className="modal-footer">
                      {canConfirm&&!confirmMode&&(
                        <button type="button" className="primary-btn" disabled={acting} onClick={()=>setConfirmMode(true)}>
                          <CheckCircle2 size={15}/> Confirm Payment
                        </button>
                      )}
                      {canProcess&&payment.status!=='Processing'&&(
                        <button type="button" className="ghost-btn" disabled={acting} onClick={()=>runStatusTransition('Processing')}>
                          <Clock size={14}/> Mark Processing
                        </button>
                      )}
                      {canFailOrCancel&&(
                        <>
                          <button type="button" className="danger-btn outline" disabled={acting} onClick={()=>setPendingStatusAction('Failed')}>
                            <XCircle size={14}/> Mark Failed
                          </button>
                          <button type="button" className="danger-btn outline" disabled={acting} onClick={()=>setPendingStatusAction('Cancelled')}>
                            <Ban size={14}/> Cancel
                          </button>
                        </>
                      )}
                      {canRefund&&(
                        <button type="button" className="danger-btn outline" disabled={acting} onClick={()=>setPendingStatusAction('Refunded')}>
                          <RotateCcw size={14}/> Issue Refund
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            ):(
              <div className="feedback-banner error"><span>{error||'Payment record unavailable.'}</span></div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
