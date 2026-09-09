import pino from 'pino';
export const createLogger=(level:string)=>pino({level,redact:{paths:['req.headers.authorization','req.headers.cookie','phone','phoneNumber','otp','token','address','exactAddress','message','supportContent','attachments','*.phone','*.token'],censor:'[REDACTED]'}});
