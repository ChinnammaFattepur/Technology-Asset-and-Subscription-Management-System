import {useEffect,useState} from 'react';
import {AnimatePresence,motion} from 'framer-motion';
import {
  X,
  Download,
  Printer,
  Pencil,
  History,
  PlusCircle
} from 'lucide-react';
import api from '../../services/api';
import {
  downloadInvoicePdf,
  formatDateTime,
  formatINR,
  formatShortDate,
  getPaymentBadgeClass
} from './paymentHelpers';

export default function InvoicePreviewModal({
  invoiceId,
  user,
  onClose,
  onEditInvoice,
  onRecordPayment,
  onViewHistory
}){
  const [invoice,setInvoice]=useState(null);
  const [transactions,setTransactions]=useState([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');

  const canManage=['Super Admin','Manager'].includes(user?.role);

  useEffect(()=>{
    if(!invoiceId) return;
    let active=true;
    setLoading(true);
    setError('');
    api.get(`/payments/invoices/${invoiceId}`)
      .then(r=>{
        if(!active) return;
        setInvoice(r.data.invoice);
        setTransactions(r.data.transactions||[]);
      })
      .catch(err=>{
        if(active) setError(err.response?.data?.message||'Unable to load invoice');
      })
      .finally(()=>{
        if(active) setLoading(false);
      });
    return ()=>{active=false};
  },[invoiceId]);

  useEffect(()=>{
    if(!invoiceId) return;
    const onEscape=e=>{if(e.key==='Escape') onClose();};
    window.addEventListener('keydown',onEscape);
    return ()=>window.removeEventListener('keydown',onEscape);
  },[invoiceId,onClose]);

  const canEdit=canManage&&invoice&&!['Paid','Cancelled'].includes(invoice.status);
  const canPay=canManage&&invoice&&invoice.status!=='Cancelled'&&Number(invoice.outstandingBalance||0)>0;

  return (
    <AnimatePresence>
      {invoiceId&&(
        <motion.div
          className="modal-backdrop invoice-print-backdrop"
          onClick={onClose}
          role="presentation"
          initial={{opacity:0}}
          animate={{opacity:1}}
          exit={{opacity:0}}
          transition={{duration:0.18}}
        >
          <motion.div
            className="modal-card invoice-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="invoice-preview-title"
            onClick={e=>e.stopPropagation()}
            initial={{opacity:0,y:16,scale:0.98}}
            animate={{opacity:1,y:0,scale:1}}
            exit={{opacity:0,y:12,scale:0.98}}
            transition={{duration:0.2,ease:'easeInOut'}}
          >
            <div className="modal-head no-print">
              <div>
                <h2 id="invoice-preview-title">Invoice Document Preview</h2>
                <p>Enterprise financial statement ready for review, print, or PDF download.</p>
              </div>
              <button type="button" className="icon-btn" onClick={onClose} aria-label="Close invoice preview">
                <X size={18}/>
              </button>
            </div>

            {loading?(
              <div className="empty-chart">Loading invoice document...</div>
            ):error?(
              <div className="feedback-banner error"><span>{error}</span></div>
            ):invoice?(
              <>
                <div className="invoice-document">
                  <div className="invoice-doc-header">
                    <div className="invoice-brand-block">
                      <div className="brand-mark" aria-hidden="true">
                        <svg viewBox="0 0 40 40" width="34" height="34" fill="none">
                          <defs>
                            <linearGradient id="primeGoldInv" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
                              <stop offset="0%" stopColor="#FCE09B"/>
                              <stop offset="50%" stopColor="#E5AD43"/>
                              <stop offset="100%" stopColor="#B87A1E"/>
                            </linearGradient>
                          </defs>
                          <path d="M10 33L15.5 8H24.5C29.8 8 33 10.9 32.1 16C31.2 21.1 26.9 23.8 21.5 23.8H16.8L14.9 33H10ZM17.8 19.2H21.7C24.6 19.2 26.6 17.9 27.1 15.6C27.5 13.4 26 12.2 23.1 12.2H19.3L17.8 19.2Z" fill="url(#primeGoldInv)"/>
                        </svg>
                      </div>
                      <div>
                        <strong className="inv-company">PrimePro Technologies</strong>
                        <span>Enterprise Asset & Financial Operations</span>
                      </div>
                    </div>

                    <div className="invoice-meta-block">
                      <span className="inv-doc-label">INVOICE</span>
                      <strong className="inv-doc-num">{invoice.invoiceNumber}</strong>
                      <div className="inv-dates">
                        <span>Invoice Date: <b>{formatShortDate(invoice.invoiceDate)}</b></span>
                        <span>Due Date: <b>{formatShortDate(invoice.dueDate)}</b></span>
                      </div>
                      <span className={`status ${getPaymentBadgeClass(invoice.status)}`}>{invoice.status}</span>
                    </div>
                  </div>

                  <div className="invoice-parties-grid">
                    <div className="invoice-party-card">
                      <small>PROVIDER INFORMATION</small>
                      <b>{invoice.provider}</b>
                      {invoice.providerDetails?.contactName&&<span>Attn: {invoice.providerDetails.contactName}</span>}
                      {invoice.providerDetails?.address&&<span>{invoice.providerDetails.address}</span>}
                      {(invoice.providerDetails?.email||invoice.providerDetails?.phone)&&(
                        <span>{[invoice.providerDetails.email,invoice.providerDetails.phone].filter(Boolean).join(' • ')}</span>
                      )}
                    </div>

                    <div className="invoice-party-card">
                      <small>BILLING INFORMATION</small>
                      <b>Department: {invoice.department}</b>
                      {(invoice.relatedServiceName||invoice.relatedPurchaseCode)&&(
                        <span>Related: {invoice.relatedServiceName||invoice.relatedPurchaseCode}</span>
                      )}
                      {invoice.description&&<span>{invoice.description}</span>}
                    </div>
                  </div>

                  <div className="table-scroll">
                    <table className="invoice-items-table">
                      <thead>
                        <tr>
                          <th>Item Description</th>
                          <th>Quantity</th>
                          <th>Unit Price</th>
                          <th>Subtotal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(invoice.items||[]).map((item,idx)=>(
                          <tr key={idx}>
                            <td><b>{item.description}</b></td>
                            <td>{item.quantity}</td>
                            <td className="amount-cell">{formatINR(item.unitPrice)}</td>
                            <td className="amount-cell">{formatINR(item.subtotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="invoice-summary-wrap">
                    <div className="invoice-summary-box">
                      <div>
                        <span>Subtotal</span>
                        <strong>{formatINR(invoice.subtotal)}</strong>
                      </div>
                      {Number(invoice.taxRate||0)>0&&(
                        <div>
                          <span>Tax ({invoice.taxRate}%)</span>
                          <strong>{formatINR(invoice.taxAmount)}</strong>
                        </div>
                      )}
                      <div className="summary-divider">
                        <span>Total Amount</span>
                        <strong>{formatINR(invoice.totalAmount)}</strong>
                      </div>
                      <div>
                        <span>Amount Paid</span>
                        <strong className="success-text">{formatINR(invoice.amountPaid)}</strong>
                      </div>
                      <div className="summary-balance">
                        <span>Outstanding Balance</span>
                        <strong className={Number(invoice.outstandingBalance)>0?'gold-text':'success-text'}>
                          {formatINR(invoice.outstandingBalance)}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="invoice-doc-footer">
                    {invoice.paymentTerms&&<p><strong>Payment Terms:</strong> {invoice.paymentTerms}</p>}
                    {invoice.notes&&<p><strong>Notes:</strong> {invoice.notes}</p>}
                    <small>Generated on {formatDateTime(new Date())} • Recorded by {invoice.createdByName}</small>
                  </div>
                </div>

                {transactions.length>0&&(
                  <div className="approval-history-box no-print">
                    <b>Linked Payment Transactions ({transactions.length})</b>
                    <div className="history-timeline">
                      {transactions.slice(0,4).map(tx=>(
                        <div className="history-item" key={tx._id}>
                          <div className="history-dot"/>
                          <div className="history-content">
                            <div className="history-row-top">
                              <b>{tx.actionType} ({tx.paymentId})</b>
                              <span>{formatDateTime(tx.transactionDate)}</span>
                            </div>
                            <small>{formatINR(tx.amount)} via {tx.paymentMethod} • {tx.status}</small>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="modal-footer no-print">
                  <button type="button" className="primary-btn" onClick={()=>downloadInvoicePdf(invoice)}>
                    <Download size={15}/> Download PDF
                  </button>
                  <button type="button" className="ghost-btn" onClick={()=>window.print()}>
                    <Printer size={15}/> Print Invoice
                  </button>
                  {canPay&&onRecordPayment&&(
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={()=>{
                        onClose();
                        onRecordPayment(invoice);
                      }}
                    >
                      <PlusCircle size={15}/> Record Payment
                    </button>
                  )}
                  {canEdit&&onEditInvoice&&(
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={()=>{
                        onClose();
                        onEditInvoice(invoice);
                      }}
                    >
                      <Pencil size={14}/> Edit Invoice
                    </button>
                  )}
                  {onViewHistory&&(
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={()=>{
                        onClose();
                        onViewHistory(invoice.invoiceNumber);
                      }}
                    >
                      <History size={14}/> View Payment History
                    </button>
                  )}
                </div>
              </>
            ):null}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
