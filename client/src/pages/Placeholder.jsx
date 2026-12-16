import {Link} from 'react-router-dom';
import {motion} from 'framer-motion';
import {Sparkles,ArrowRight} from 'lucide-react';

export default function Placeholder({title}){
  return (
    <motion.div
      initial={{opacity:0,y:8}}
      animate={{opacity:1,y:0}}
      transition={{duration:0.24,ease:'easeInOut'}}
    >
      <div className="page-title-row">
        <div>
          <h1>{title}</h1>
          <p>This module is reserved in the PrimePro navigation and scheduled for upcoming rollout.</p>
        </div>
      </div>

      <section className="panel placeholder">
        <div className="placeholder-icon" aria-hidden="true">
          <Sparkles size={24}/>
        </div>
        <span className="placeholder-badge">Scheduled Enterprise Module</span>
        <h2>{title}</h2>
        <p>
          This workspace uses the shared PrimePro design system, role-based access control, and API architecture.
          Continue managing active workflows from the modules below.
        </p>
        <div className="placeholder-links">
          <Link to="/" className="ghost-btn">
            Dashboard <ArrowRight size={14}/>
          </Link>
          <Link to="/services" className="ghost-btn">
            Services <ArrowRight size={14}/>
          </Link>
          <Link to="/renewals" className="ghost-btn">
            Renewals <ArrowRight size={14}/>
          </Link>
          <Link to="/purchases" className="ghost-btn">
            Purchases <ArrowRight size={14}/>
          </Link>
          <Link to="/approvals" className="primary-btn">
            Approvals <ArrowRight size={14}/>
          </Link>
        </div>
      </section>
    </motion.div>
  );
}
