import Service from '../models/Service.js';
import {andFilters,departmentScope,userDepartmentName} from '../utils/recordScope.js';

const ALLOWED_BILLING_CYCLES=['Monthly','Quarterly','Yearly','One-time'];
const ALLOWED_STATUSES=['Active','Upcoming','Expired','Cancelled'];

function escapeRegex(value){
  return String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
}

function getDateBoundaries(){
  const now=new Date();
  const startOfToday=new Date(now.getFullYear(),now.getMonth(),now.getDate(),0,0,0,0);
  const endOfToday=new Date(now.getFullYear(),now.getMonth(),now.getDate(),23,59,59,999);
  const endOfWeek=new Date(now.getFullYear(),now.getMonth(),now.getDate()+6,23,59,59,999);
  const endOfMonth=new Date(now.getFullYear(),now.getMonth()+1,0,23,59,59,999);
  return {startOfToday,endOfToday,endOfWeek,endOfMonth};
}

export async function getRenewalSummary(req,res,next){
  try{
    const {startOfToday,endOfToday,endOfWeek,endOfMonth}=getDateBoundaries();
    const scope=req.user.role==='Employee'?{owner:req.user._id}:await departmentScope(req.user);

    const [
      totalUpcoming,
      dueToday,
      dueThisWeek,
      dueThisMonth,
      expiredCount,
      expenditureAgg,
      providers,
      departments
    ]=await Promise.all([
      Service.countDocuments(andFilters(scope,{
        status:{$nin:['Cancelled','Expired']},
        renewalDate:{$gte:startOfToday}
      })),
      Service.countDocuments(andFilters(scope,{
        status:{$ne:'Cancelled'},
        renewalDate:{$gte:startOfToday,$lte:endOfToday}
      })),
      Service.countDocuments(andFilters(scope,{
        status:{$ne:'Cancelled'},
        renewalDate:{$gte:startOfToday,$lte:endOfWeek}
      })),
      Service.countDocuments(andFilters(scope,{
        status:{$ne:'Cancelled'},
        renewalDate:{$gte:startOfToday,$lte:endOfMonth}
      })),
      Service.countDocuments(andFilters(scope,{
        $or:[
          {status:'Expired'},
          {renewalDate:{$lt:startOfToday},status:{$ne:'Cancelled'}}
        ]
      })),
      Service.aggregate([
        {$match:andFilters(scope,
          {
            status:{$nin:['Cancelled','Expired']},
            renewalDate:{$gte:startOfToday}
          })},
        {$group:{_id:null,total:{$sum:'$amount'}}}
      ]),
      Service.distinct('provider',scope),
      Service.distinct('department',scope)
    ]);

    res.json({
      totalUpcomingRenewals:totalUpcoming,
      dueToday,
      dueThisWeek,
      dueThisMonth,
      expiredSubscriptions:expiredCount,
      totalRenewalExpenditure:expenditureAgg[0]?.total||0,
      filters:{
        providers:providers.filter(Boolean).sort((a,b)=>a.localeCompare(b)),
        departments:departments.filter(Boolean).sort((a,b)=>a.localeCompare(b))
      }
    });
  }catch(e){next(e)}
}

export async function listRenewals(req,res,next){
  try{
    const {
      scope='upcoming',
      range='30d',
      startDate,
      endDate,
      search,
      provider,
      department,
      status,
      autoRenew,
      sort='renewal_asc'
    }=req.query;

    const {startOfToday}=getDateBoundaries();
    const q={};

    if(scope==='upcoming'){
      q.status={$nin:['Cancelled','Expired']};
      if(range==='custom'){
        const dateFilter={};
        if(startDate){
          const s=new Date(startDate);
          if(Number.isNaN(s.getTime())) return res.status(400).json({message:'Invalid custom start date'});
          s.setHours(0,0,0,0);
          dateFilter.$gte=s;
        }
        if(endDate){
          const e=new Date(endDate);
          if(Number.isNaN(e.getTime())) return res.status(400).json({message:'Invalid custom end date'});
          e.setHours(23,59,59,999);
          dateFilter.$lte=e;
        }
        if(dateFilter.$gte&&dateFilter.$lte&&dateFilter.$lte<dateFilter.$gte){
          return res.status(400).json({message:'End date cannot be earlier than start date'});
        }
        q.renewalDate=Object.keys(dateFilter).length?dateFilter:{$gte:startOfToday};
      }else if(range==='all'){
        q.renewalDate={$gte:startOfToday};
      }else{
        const daysMap={'7d':7,'15d':15,'30d':30,'60d':60,'90d':90};
        const days=daysMap[range]||30;
        const limitDate=new Date(startOfToday);
        limitDate.setDate(limitDate.getDate()+days);
        limitDate.setHours(23,59,59,999);
        q.renewalDate={$gte:startOfToday,$lte:limitDate};
      }
    }else if(scope==='schedule'){
      q.renewalDate={$ne:null};
      if(startDate||endDate){
        const dateFilter={};
        if(startDate){
          const s=new Date(startDate);
          if(Number.isNaN(s.getTime())) return res.status(400).json({message:'Invalid schedule start date'});
          s.setHours(0,0,0,0);
          dateFilter.$gte=s;
        }
        if(endDate){
          const e=new Date(endDate);
          if(Number.isNaN(e.getTime())) return res.status(400).json({message:'Invalid schedule end date'});
          e.setHours(23,59,59,999);
          dateFilter.$lte=e;
        }
        q.renewalDate=dateFilter;
      }
    }else if(scope==='expired'){
      q.$or=[
        {status:'Expired'},
        {renewalDate:{$lt:startOfToday},status:{$ne:'Cancelled'}}
      ];
    }

    if(status&&ALLOWED_STATUSES.includes(status)){
      q.status=status;
    }
    if(provider&&String(provider).trim()){
      q.provider=String(provider).trim();
    }
    if(department&&String(department).trim()){
      q.department=String(department).trim();
    }
    if(autoRenew==='true') q.autoRenew=true;
    if(autoRenew==='false') q.autoRenew=false;

    if(search&&String(search).trim()){
      const pattern=escapeRegex(String(search).trim());
      const searchOr=[
        {name:{$regex:pattern,$options:'i'}},
        {provider:{$regex:pattern,$options:'i'}},
        {department:{$regex:pattern,$options:'i'}},
        {plan:{$regex:pattern,$options:'i'}}
      ];
      if(q.$or){
        q.$and=[{$or:q.$or},{$or:searchOr}];
        delete q.$or;
      }else{
        q.$or=searchOr;
      }
    }

    const sortMap={
      renewal_asc:{renewalDate:1,name:1},
      renewal_desc:{renewalDate:-1,name:1},
      amount_desc:{amount:-1,renewalDate:1},
      amount_asc:{amount:1,renewalDate:1},
      name_asc:{name:1}
    };

    const recordScope=req.user.role==='Employee'?{owner:req.user._id}:await departmentScope(req.user);
    const items=await Service.find(andFilters(recordScope,q))
      .populate('owner','name email role')
      .sort(sortMap[sort]||sortMap.renewal_asc)
      .limit(200);

    res.json({items,total:items.length});
  }catch(e){next(e)}
}

export async function updateRenewal(req,res,next){
  try{
    const service=await Service.findById(req.params.id);
    if(!service) return res.status(404).json({message:'Subscription record not found'});
    if(req.user.role==='Manager'&&service.department!==await userDepartmentName(req.user)) return res.status(403).json({message:'You do not have access to this department renewal.'});

    const updates={};
    if(req.body.autoRenew!==undefined){
      updates.autoRenew=Boolean(req.body.autoRenew);
    }
    if(req.body.status!==undefined){
      if(!ALLOWED_STATUSES.includes(req.body.status)){
        return res.status(400).json({message:'Invalid renewal status'});
      }
      updates.status=req.body.status;
    }
    if(req.body.billingCycle!==undefined){
      if(!ALLOWED_BILLING_CYCLES.includes(req.body.billingCycle)){
        return res.status(400).json({message:'Invalid billing cycle'});
      }
      updates.billingCycle=req.body.billingCycle;
    }
    if(req.body.renewalDate!==undefined){
      if(req.body.renewalDate===null||req.body.renewalDate===''){
        updates.renewalDate=null;
      }else{
        const nextDate=new Date(req.body.renewalDate);
        if(Number.isNaN(nextDate.getTime())) return res.status(400).json({message:'Invalid renewal date'});
        updates.renewalDate=nextDate;
      }
    }
    if(req.body.notes!==undefined){
      updates.notes=String(req.body.notes).trim();
    }

    const updated=await Service.findByIdAndUpdate(req.params.id,updates,{returnDocument:'after',runValidators:true})
      .populate('owner','name email role');
    res.json(updated);
  }catch(e){
    if(e.name==='CastError'||e.name==='ValidationError') return res.status(400).json({message:e.message});
    next(e);
  }
}
