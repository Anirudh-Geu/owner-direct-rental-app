import type { UserRole } from '@rental/contracts';
export interface AuthenticatedUser { id:string; roles:UserRole[]; phoneVerified:boolean; mfaVerified:boolean }
declare module 'express-serve-static-core' { interface Request { correlationId:string; user?:AuthenticatedUser } }
