export const PAYMENT_METHODS=[
  'Bank Transfer',
  'UPI',
  'Credit Card',
  'Debit Card',
  'Cash',
  'Cheque',
  'Other'
];

export const PAYMENT_STATUSES=[
  'Pending',
  'Processing',
  'Partially Paid',
  'Paid',
  'Overdue',
  'Failed',
  'Refunded',
  'Cancelled'
];

export const INVOICE_STATUSES=[
  'Draft',
  'Issued',
  'Pending',
  'Partially Paid',
  'Paid',
  'Overdue',
  'Cancelled'
];

export const DATE_RANGE_FILTERS=[
  {id:'all',label:'All Time'},
  {id:'today',label:'Today'},
  {id:'week',label:'This Week'},
  {id:'month',label:'This Month'},
  {id:'year',label:'This Year'},
  {id:'custom',label:'Custom Range'}
];

export function formatINR(val){
  const n=Number(val||0);
  const hasDecimals=Math.abs(n%1)>0.001;
  return `₹${n.toLocaleString('en-IN',{
    minimumFractionDigits:hasDecimals?2:0,
    maximumFractionDigits:2
  })}`;
}

export function formatCompactINR(val){
  const n=Number(val||0);
  if(n===0) return '₹0';
  if(n>=10000000) return `₹${(n/10000000).toFixed(1).replace(/\.0$/,'')}Cr`;
  if(n>=100000) return `₹${(n/100000).toFixed(1).replace(/\.0$/,'')}L`;
  if(n>=1000) return `₹${Math.round(n/1000)}K`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

export function formatShortDate(val){
  if(!val) return '—';
  const d=new Date(val);
  if(Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
}

export function formatDateTime(val){
  if(!val) return '—';
  const d=new Date(val);
  if(Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB',{
    day:'2-digit',
    month:'short',
    year:'numeric',
    hour:'2-digit',
    minute:'2-digit'
  });
}

export function toDateInput(val){
  if(!val) return '';
  const d=new Date(val);
  if(Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0,10);
}

export function getPaymentBadgeClass(status){
  if(status==='Paid') return 'success';
  if(status==='Pending'||status==='Issued') return 'due';
  if(status==='Processing') return 'upcoming';
  if(status==='Overdue'||status==='Failed') return 'danger';
  if(status==='Partially Paid') return 'purple';
  if(status==='Refunded') return 'refunded';
  return 'neutral';
}

export function isRecordOverdue(record){
  if(!record?.dueDate) return false;
  if(['Paid','Cancelled','Refunded'].includes(record.status)) return false;
  const now=new Date();
  const startToday=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  const due=new Date(record.dueDate);
  return due<startToday&&Number(record.outstandingBalance??record.paymentAmount??0)>0;
}

function pdfEscape(str){
  return String(str??'')
    .replace(/[^\x20-\x7E]/g,' ')
    .replace(/\\/g,'\\\\')
    .replace(/\(/g,'\\(')
    .replace(/\)/g,'\\)');
}

function formatPdfMoney(val){
  const n=Number(val||0);
  return `INR ${n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
}

function wrapText(text,maxLen=58){
  const words=String(text||'').split(/\s+/).filter(Boolean);
  const lines=[];
  let cur='';
  for(const w of words){
    if((cur?`${cur} ${w}`:w).length>maxLen){
      if(cur) lines.push(cur);
      cur=w;
    }else{
      cur=cur?`${cur} ${w}`:w;
    }
  }
  if(cur) lines.push(cur);
  return lines.length?lines:[''];
}

export function downloadInvoicePdf(invoice){
  if(!invoice) return;
  const ops=[];
  let y=770;
  const line=(x,yPos,text,size=10,bold=false,color='0.12 0.14 0.18')=>{
    ops.push(`BT /${bold?'F2':'F1'} ${size} Tf ${color} rg 1 0 0 1 ${x} ${yPos} Tm (${pdfEscape(text)}) Tj ET`);
  };
  const hRule=(yPos,color='0.82 0.84 0.88')=>{
    ops.push(`${color} RG 0.75 w 48 ${yPos} m 547 ${yPos} l S`);
  };

  // Header band
  ops.push('0.05 0.06 0.08 rg 40 725 515 72 re f');
  line(54,768,'PRIMEPRO TECHNOLOGIES',15,true,'0.90 0.68 0.26');
  line(54,750,'Enterprise Asset & Subscription Billing',9,false,'0.72 0.75 0.80');
  line(415,768,'INVOICE',16,true,'1 1 1');
  line(415,750,`No: ${invoice.invoiceNumber}`,10,true,'0.90 0.68 0.26');
  line(415,736,`Status: ${invoice.status}`,9,false,'0.85 0.87 0.90');

  y=700;
  line(48,y,'PROVIDER INFORMATION',9,true,'0.45 0.48 0.55');
  line(310,y,'BILLING DETAILS',9,true,'0.45 0.48 0.55');
  y-=15;
  line(48,y,invoice.provider||'—',11,true);
  line(310,y,`Department: ${invoice.department||'Unassigned'}`,10,false);
  y-=14;
  if(invoice.providerDetails?.contactName){
    line(48,y,`Attn: ${invoice.providerDetails.contactName}`,9);
  }
  line(310,y,`Invoice Date: ${formatShortDate(invoice.invoiceDate)}`,10,false);
  y-=14;
  if(invoice.providerDetails?.email||invoice.providerDetails?.phone){
    line(48,y,[invoice.providerDetails.email,invoice.providerDetails.phone].filter(Boolean).join(' | '),9);
  }
  line(310,y,`Due Date: ${formatShortDate(invoice.dueDate)}`,10,false);
  y-=14;
  if(invoice.providerDetails?.address){
    line(48,y,invoice.providerDetails.address.slice(0,48),9);
  }
  const related=invoice.relatedServiceName||invoice.relatedPurchaseCode;
  if(related){
    line(310,y,`Related: ${related.slice(0,40)}`,9);
  }

  y-=20;
  hRule(y);
  y-=18;

  if(invoice.description){
    line(48,y,`Summary: ${invoice.description.slice(0,85)}`,9.5,false,'0.25 0.28 0.34');
    y-=18;
  }

  // Table header
  ops.push('0.94 0.95 0.97 rg 48 '+(y-5)+' 499 20 re f');
  line(54,y,'ITEM DESCRIPTION',9,true,'0.25 0.28 0.34');
  line(330,y,'QTY',9,true,'0.25 0.28 0.34');
  line(385,y,'UNIT PRICE',9,true,'0.25 0.28 0.34');
  line(470,y,'SUBTOTAL',9,true,'0.25 0.28 0.34');
  y-=22;

  for(const item of invoice.items||[]){
    const descLines=wrapText(item.description,44);
    line(54,y,descLines[0],9.5,false);
    line(330,y,String(item.quantity),9.5,false);
    line(385,y,formatPdfMoney(item.unitPrice),9.5,false);
    line(470,y,formatPdfMoney(item.subtotal),9.5,true);
    y-=14;
    for(const extra of descLines.slice(1)){
      line(54,y,extra,9,false,'0.35 0.38 0.44');
      y-=12;
    }
    hRule(y+6,'0.91 0.92 0.94');
    y-=8;
    if(y<150) break;
  }

  y-=10;
  line(340,y,'Subtotal:',10,false,'0.35 0.38 0.44');
  line(450,y,formatPdfMoney(invoice.subtotal),10,true);
  y-=16;

  if(Number(invoice.taxRate||0)>0){
    line(340,y,`Tax (${invoice.taxRate}%):`,10,false,'0.35 0.38 0.44');
    line(450,y,formatPdfMoney(invoice.taxAmount),10,true);
    y-=16;
  }

  line(340,y,'Total Amount:',11,true);
  line(450,y,formatPdfMoney(invoice.totalAmount),11,true);
  y-=16;
  line(340,y,'Amount Paid:',10,false,'0.10 0.55 0.32');
  line(450,y,formatPdfMoney(invoice.amountPaid),10,true,'0.10 0.55 0.32');
  y-=16;
  line(340,y,'Outstanding Balance:',10.5,true,'0.75 0.20 0.24');
  line(450,y,formatPdfMoney(invoice.outstandingBalance),10.5,true,'0.75 0.20 0.24');

  y-=28;
  hRule(y);
  y-=16;

  if(invoice.paymentTerms){
    line(48,y,`Payment Terms: ${invoice.paymentTerms.slice(0,85)}`,9,false,'0.35 0.38 0.44');
    y-=14;
  }
  if(invoice.notes){
    line(48,y,`Notes: ${invoice.notes.slice(0,90)}`,9,false,'0.35 0.38 0.44');
    y-=14;
  }
  line(48,54,`Generated on ${formatDateTime(new Date())} | PrimePro Financial Management`,8.5,false,'0.45 0.48 0.55');

  const streamContent=ops.join('\n');
  const objects=[
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n'
  ];

  let pdf='%PDF-1.4\n';
  const offsets=[0];
  for(const obj of objects){
    offsets.push(pdf.length);
    pdf+=obj;
  }
  const xrefPos=pdf.length;
  pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
  for(let i=1;i<=objects.length;i++){
    pdf+=`${String(offsets[i]).padStart(10,'0')} 00000 n \n`;
  }
  pdf+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  const blob=new Blob([pdf],{type:'application/pdf'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download=`${invoice.invoiceNumber||'PrimePro-Invoice'}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
}
