import type { UserRole } from '@rental/contracts';
export interface AuthenticatedUser { id:string; roles:UserRole[]; phoneVerified:boolean; mfaVerified:boolean }
declare global { namespace Express { interface Request { correlationId:string; user?:AuthenticatedUser } } }
