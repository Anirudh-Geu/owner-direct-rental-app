import type { AuthenticatedUser } from '../types.js';
export interface AuthenticationProvider { readonly name:string; verifyToken(token:string):Promise<AuthenticatedUser>; }
export class InvalidTokenError extends Error {}
