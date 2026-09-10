import type {AuthenticationProvider} from './provider.js';import {InvalidTokenError} from './provider.js';
export interface FirebaseTokenVerifier {verifyIdToken(token:string):Promise<{uid:string;phone_number?:string}>}
/** Adapter boundary; the production bootstrap must inject the Firebase Admin verifier. */
export class FirebaseAuthenticationProvider implements AuthenticationProvider {readonly name='firebase';constructor(private readonly verifier:FirebaseTokenVerifier){}async verifyToken(token:string){try{const decoded=await this.verifier.verifyIdToken(token);return{id:decoded.uid,roles:['seeker' as const],phoneVerified:Boolean(decoded.phone_number),mfaVerified:false}}catch{throw new InvalidTokenError('Invalid identity token')}}}
