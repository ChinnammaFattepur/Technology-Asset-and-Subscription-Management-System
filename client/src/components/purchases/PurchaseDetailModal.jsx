import {useEffect,useState} from 'react';
import {AnimatePresence,motion} from 'framer-motion';
import {
  X,
  CheckCircle2,
  XCircle,
  MessageSquareWarning,
  Send,
  PackageCheck,
  Clock,
  FileText,
  ExternalLink,
  AlertTriangle,
  Ban,
  Trash2
} from 'lucide-react';
import api from '../../services/api';
import {
  formatDateTime,
  formatINR,
  formatShortDate,
  getPriorityBadgeClass,
  getStatusBadgeClass
} from './purchaseHelpers';

export default function PurchaseDetailModal({
  requestIdOrId,
  user,
  onClose,
  onUpdated,
  onEditDraft
}){
  const [request,setRequest]=useState(null);
  const [history,setHistory]=useState([]);
  const [config,setConfig]=useState(null);
  const [loading,setLoading]=useState(false);
  const [comments,setComments]=useState('');
  const [pendingConfirm,setPendingConfirm]=useState(null);
  const [acting,setActing]=useState(false);
  const [error,setError]=useState('');

  useEffect(()=>{
    if(!requestIdOrId) return;
    let active=true;
    setLoading(true);
    setError('');
    setComments('');
    setPendingConfirm(null);
    api.get(`/approvals/${requestIdOrId}`)
      .then(r=>{
        if(active){
          setRequest(r.data.request);
          setHistory(r.data.history||[]);
          setConfig(r.data.config||null);
        }
      })
      .catch(err=>{
        if(active) setError(err.response?.data?.message||'Unable to load request details');
      })
      .finally(()=>{
        if(active) setLoading(false);
      });
    return ()=>{active=false};
  },[requestIdOrId]);

  useEffect(()=>{
    if(!requestIdOrId) return;
    const onEscape=e=>{
      if(e.key==='Escape') onClose();
    };
    window.addEventListener('keydown',onEscape);
    return ()=>window.removeEventListener('keydown',onEscape);
  },[requestIdOrId,onClose]);

  const isOwner=request&&String(request.requestedBy?._id||request.requestedBy)===String(user?.id||user?._id);
  const canApproveStage=
    request&&
    request.status==='Pending Approval'&&
    ['Manager','Super Admin'].includes(user?.role)&&
    request.currentApproverRole===user?.role&&
    (!isOwner||Boolean(config?.allowSelfApproval));
  const canFulfill=request&&['Super Admin','Manager'].includes(user?.role)&&['Approved','Processing'].includes(request.status);
  const canCancel=request&&(isOwner||user?.role==='Super Admin')&&['Draft','Submitted','Pending Approval','Changes Requested'].includes(request.status);
  const canEdit=request&&(isOwner||user?.role==='Super Admin')&&['Draft','Changes Requested'].includes(request.status);
  const isOverdue=Boolean(
    request&&
    request.status==='Pending Approval'&&
    request.dueBy&&
    new Date(request.dueBy).getTime()<Date.now()
  );

  async function runAction(actionType){
    if(!request) return;
    setError('');
    if(['reject','request-changes'].includes(actionType)&&comments.trim().length<3){
      setError('Please enter comments (at least 3 characters) before submitting.');
      return;
    }

    setActing(true);
    try{
      if(actionType==='approve'){
        await api.post(`/approvals/${request._id}/approve`,{comments});
      }else if(actionType==='reject'){
        await api.post(`/approvals/${request._id}/reject`,{comments});
      }else if(actionType==='request-changes'){
        await api.post(`/approvals/${request._id}/request-changes`,{comments});
      }else if(actionType==='resubmit'){
        await api.post(`/approvals/${request._id}/resubmit`,{comments});
      }else if(actionType==='submit'){
        await api.post(`/purchases/${request._id}/submit`,{comments});
      }else if(actionType==='cancel'){
        await api.post(`/purchases/${request._id}/cancel`,{comments});
      }else if(actionType==='delete'){
        await api.delete(`/purchases/${request._id}`);
      }else if(actionType==='process'){
        await api.post(`/purchases/${request._id}/fulfill`,{status:'Processing',comments});
      }else if(actionType==='complete'){
        await api.post(`/purchases/${request._id}/fulfill`,{status:'Completed',comments});
      }
      setPendingConfirm(null);
      onUpdated();
      onClose();
    }catch(err){
      setError(err.response?.data?.message||'Action could not be completed');
      setPendingConfirm(null);
    }finally{
      setActing(false);
    }
  }

  return (
    <AnimatePresence>
      {requestIdOrId&&(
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
            className="modal-card purchase-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="detail-modal-title"
            onClick={e=>e.stopPropagation()}
            initial={{opacity:0,y:16,scale:0.98}}
            animate={{opacity:1,y:0,scale:1}}
            exit={{opacity:0,y:12,scale:0.98}}
            transition={{duration:0.2,ease:'easeInOut'}}
          >
          <div className="modal-head">
            <div>
              {request&&(
                <div className="detail-badges">
                  <span className="request-id-pill">{request.requestId}</span>
                  <span className={`status ${getStatusBadgeClass(request.status)}`}>{request.status}</span>
                  <span className={`status ${getPriorityBadgeClass(request.priority)}`}>{request.priority}</span>
                </div>
              )}
              <h2 id="detail-modal-title">{request?.title||'Purchase Request Details'}</h2>
              {request&&<p>{request.provider} • {request.category} • {request.department}</p>}
            </div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close details">
              <X size={18}/>
            </button>
          </div>

          {loading?(
            <div className="empty-chart">Loading request and approval history...</div>
          ):request?(
            <>
              <div className="renewal-detail-grid">
                <div className="detail-box">
                  <span>Requested By</span>
                  <strong>{request.requestedByName} ({request.requestedBy?.role||'Employee'})</strong>
                  {request.requestedBy?.email&&<small className="detail-sub">{request.requestedBy.email}</small>}
                </div>
                <div className="detail-box">
                  <span>Department</span>
                  <strong>{request.department}</strong>
                </div>
                <div className="detail-box">
                  <span>Vendor / Provider</span>
                  <strong>{request.provider}</strong>
                </div>
                <div className="detail-box">
                  <span>Item & Quantity</span>
                  <strong>{request.itemName} × {request.quantity} ({formatINR(request.unitPrice)} each)</strong>
                </div>
                <div className="detail-box">
                  <span>Estimated Total Amount</span>
                  <strong className="gold-text">{formatINR(request.estimatedAmount)}</strong>
                </div>
                <div className="detail-box">
                  <span>Expected Purchase Date</span>
                  <strong>{formatShortDate(request.expectedPurchaseDate)}</strong>
                </div>
                <div className="detail-box">
                  <span>Request / Submitted Date</span>
                  <strong>{formatShortDate(request.submittedAt||request.requestDate)}</strong>
                </div>
                <div className="detail-box">
                  <span>Approval Due By</span>
                  <strong className={isOverdue?'danger-text':''}>
                    {request.dueBy?formatShortDate(request.dueBy):'—'}
                    {isOverdue?' (Overdue)':''}
                  </strong>
                </div>
              </div>

              <div className="detail-text-section">
                <div>
                  <span>Business Justification</span>
                  <p>{request.businessJustification}</p>
                </div>
                {request.description&&(
                  <div>
                    <span>Description</span>
                    <p>{request.description}</p>
                  </div>
                )}
              </div>

              {request.attachments?.length>0&&(
                <div className="detail-attachments">
                  <span>Supporting Documents ({request.attachments.length})</span>
                  <div className="attachment-chips">
                    {request.attachments.map((att,i)=>(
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

              {request.approvalChain?.length>0&&(
                <div className="approval-stages-box">
                  <div className="stages-head">
                    <b>Approval Stages</b>
                    {request.currentApproverRole&&(
                      <span>Awaiting: {request.currentApproverRole} (Level {request.approvalLevel} of {request.totalApprovalLevels})</span>
                    )}
                  </div>
                  <div className="stages-grid">
                    {request.approvalChain.map(stage=>(
                      <div className={`stage-card ${stage.status.toLowerCase().replace(/\s+/g,'-')}`} key={stage.level}>
                        <div className="stage-top">
                          <b>Level {stage.level}: {stage.role}</b>
                          <span className={`status ${getStatusBadgeClass(stage.status==='Pending'?'Pending Approval':stage.status)}`}>
                            {stage.status}
                          </span>
                        </div>
                        <small>{stage.label}</small>
                        {stage.decidedByName&&(
                          <small className="stage-decider">
                            {stage.decidedByName} • {formatDateTime(stage.decidedAt)}
                          </small>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="approval-history-box">
                <b>Approval & Activity History</b>
                {history.length?(
                  <div className="history-timeline">
                    {history.map(h=>(
                      <div className="history-item" key={h._id}>
                        <div className="history-dot"/>
                        <div className="history-content">
                          <div className="history-row-top">
                            <b>{h.decision}</b>
                            <span>{formatDateTime(h.decidedAt)}</span>
                          </div>
                          <small>
                            By {h.approverName} ({h.approverRole})
                            {h.approvalLevel>0?` • Level ${h.approvalLevel}`:''}
                          </small>
                          {h.comments&&<p>{h.comments}</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                ):(
                  <p className="history-empty">No workflow actions recorded yet (saved as Draft).</p>
                )}
              </div>

              {error&&<div className="feedback-banner error" role="alert"><span>{error}</span></div>}

              {(canApproveStage||canFulfill||canCancel||canEdit)&&(
                <div className="detail-action-panel">
                  <label className="comment-input-label">
                    <span>Comments / Notes {canApproveStage?'(required for Reject / Request Changes)':''}</span>
                    <textarea
                      rows={2}
                      value={comments}
                      onChange={e=>setComments(e.target.value)}
                      placeholder="Enter decision remarks or review comments..."
                    />
                  </label>

                  {pendingConfirm&&(
                    <div className="confirm-submit-box" role="alertdialog" aria-label="Confirm workflow decision">
                      <div className="confirm-copy">
                        <AlertTriangle size={18}/>
                        <div>
                          <b>Confirm {pendingConfirm==='approve'?'Approval':'Rejection'}</b>
                          <p>
                            Are you sure you want to {pendingConfirm} <strong>{request.requestId}</strong> ({formatINR(request.estimatedAmount)})?
                          </p>
                        </div>
                      </div>
                      <div className="confirm-actions">
                        <button
                          type="button"
                          className={pendingConfirm==='approve'?'primary-btn':'danger-btn'}
                          disabled={acting}
                          onClick={()=>runAction(pendingConfirm)}
                        >
                          {acting?'Processing...':`Confirm ${pendingConfirm==='approve'?'Approve':'Reject'}`}
                        </button>
                        <button type="button" className="ghost-btn" disabled={acting} onClick={()=>setPendingConfirm(null)}>
                          Back
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="modal-footer">
                    {canApproveStage&&(
                      <>
                        <button type="button" className="primary-btn" disabled={acting} onClick={()=>setPendingConfirm('approve')}>
                          <CheckCircle2 size={15}/> Approve
                        </button>
                        <button type="button" className="ghost-btn" disabled={acting} onClick={()=>runAction('request-changes')}>
                          <MessageSquareWarning size={15}/> Request Changes
                        </button>
                        <button type="button" className="danger-btn" disabled={acting} onClick={()=>{
                          if(comments.trim().length<3){
                            setError('Please enter rejection comments (at least 3 characters) before rejecting.');
                            return;
                          }
                          setPendingConfirm('reject');
                        }}>
                          <XCircle size={15}/> Reject
                        </button>
                      </>
                    )}

                    {request.status==='Draft'&&(isOwner||user?.role==='Super Admin')&&(
                      <button type="button" className="primary-btn" disabled={acting} onClick={()=>runAction('submit')}>
                        <Send size={14}/> Submit for Approval
                      </button>
                    )}

                    {request.status==='Changes Requested'&&(isOwner||user?.role==='Super Admin')&&(
                      <button type="button" className="primary-btn" disabled={acting} onClick={()=>runAction('resubmit')}>
                        <Send size={14}/> Resubmit
                      </button>
                    )}

                    {canEdit&&onEditDraft&&(
                      <button type="button" className="ghost-btn" disabled={acting} onClick={()=>{onClose();onEditDraft(request);}}>
                        Edit Request
                      </button>
                    )}

                    {canFulfill&&request.status==='Approved'&&(
                      <button type="button" className="primary-btn" disabled={acting} onClick={()=>runAction('process')}>
                        <Clock size={14}/> Move to Processing
                      </button>
                    )}

                    {canFulfill&&request.status==='Processing'&&(
                      <button type="button" className="primary-btn" disabled={acting} onClick={()=>runAction('complete')}>
                        <PackageCheck size={14}/> Mark Completed
                      </button>
                    )}

                    {canCancel&&(
                      <button type="button" className="danger-btn outline" disabled={acting} onClick={()=>runAction('cancel')}>
                        <Ban size={14}/> Cancel Request
                      </button>
                    )}

                    {request.status==='Draft'&&(isOwner||user?.role==='Super Admin')&&(
                      <button type="button" className="danger-btn outline" disabled={acting} onClick={()=>runAction('delete')}>
                        <Trash2 size={14}/> Delete Draft
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          ):(
            <div className="feedback-banner error"><span>{error||'Request unavailable.'}</span></div>
          )}
        </motion.div>
      </motion.div>
      )}
    </AnimatePresence>
  );
}
