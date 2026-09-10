import type {ErrorCode} from '@rental/contracts';
export class AppError extends Error {constructor(public readonly status:number,public readonly code:ErrorCode,message:string,public readonly details?:unknown){super(message)}}
