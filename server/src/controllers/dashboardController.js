import Service from '../models/Service.js';
import PurchaseRequest from '../models/PurchaseRequest.js';
import {andFilters,departmentScope} from '../utils/recordScope.js';

export async function summary(req,res,next){
  try{
    const now=new Date(),soon=new Date(now);
    soon.setDate(soon.getDate()+30);
    const scope=req.user.role==='Employee'?{owner:req.user._id}:await departmentScope(req.user);
    const [total,active,expired,upcoming,monthly,category,totalPurchaseRequests,pendingPurchaseRequests]=await Promise.all([
      Service.countDocuments(scope),
      Service.countDocuments(andFilters(scope,{status:'Active'})),
      Service.countDocuments(andFilters(scope,{$or:[{status:'Expired'},{renewalDate:{$lt:now}}]})),
      Service.countDocuments(andFilters(scope,{renewalDate:{$gte:now,$lte:soon},status:{$ne:'Cancelled'}})),
      Service.aggregate([{$match:andFilters(scope,{status:'Active'})},{$group:{_id:null,total:{$sum:'$amount'}}}]),
      Service.aggregate([{$match:andFilters(scope,{status:'Active'})},{$group:{_id:'$category',amount:{$sum:'$amount'},count:{$sum:1}}},{$sort:{amount:-1}}]),
      req.user.role==='Employee'?PurchaseRequest.countDocuments({requestedBy:req.user._id}):0,
      req.user.role==='Employee'?PurchaseRequest.countDocuments({requestedBy:req.user._id,status:{$in:['Submitted','Pending Approval']}}):0
    ]);
    res.json({totalServices:total,activeSubscriptions:active,expiredServices:expired,upcomingRenewals:upcoming,monthlyExpenditure:monthly[0]?.total||0,category,totalPurchaseRequests,pendingPurchaseRequests});
  }catch(error){next(error);}
}
