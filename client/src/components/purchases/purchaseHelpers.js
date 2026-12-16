import {DEFAULT_CATEGORIES} from '../../pages/Services';

export const DEFAULT_PURCHASE_CATEGORIES=DEFAULT_CATEGORIES;
export const PURCHASE_PRIORITIES=['Low','Medium','High','Urgent'];
export const PURCHASE_STATUSES=[
  'Draft',
  'Submitted',
  'Pending Approval',
  'Changes Requested',
  'Approved',
  'Rejected',
  'Processing',
  'Completed',
  'Cancelled'
];

export function formatINR(value){
  const amount=Number(value||0);
  const hasDecimals=Math.abs(amount%1)>0.001;
  return `₹${amount.toLocaleString('en-IN',{
    minimumFractionDigits:hasDecimals?2:0,
    maximumFractionDigits:2
  })}`;
}

export function formatShortDate(value){
  if(!value) return '—';
  const date=new Date(value);
  if(Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
}

export function formatDateTime(value){
  if(!value) return '—';
  const date=new Date(value);
  if(Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-GB',{
    day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'
  });
}

export function getPriorityBadgeClass(priority){
  if(priority==='Urgent') return 'danger';
  if(priority==='High') return 'due';
  if(priority==='Medium') return 'upcoming';
  return 'neutral';
}

export function getStatusBadgeClass(status){
  if(['Approved','Completed'].includes(status)) return 'success';
  if(['Submitted','Pending Approval','Processing'].includes(status)) return 'upcoming';
  if(status==='Changes Requested') return 'due';
  if(['Rejected','Cancelled'].includes(status)) return 'danger';
  return 'neutral';
}
