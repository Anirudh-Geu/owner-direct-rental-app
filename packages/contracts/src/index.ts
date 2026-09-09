import { z } from 'zod';
export const userRoles = ['seeker', 'owner', 'pg_manager', 'moderator', 'administrator'] as const;
export const UserRoleSchema = z.enum(userRoles);
export type UserRole = z.infer<typeof UserRoleSchema>;
export const ErrorCodeSchema = z.enum(['AUTH_REQUIRED','TOKEN_INVALID','FORBIDDEN','NOT_FOUND','VALIDATION_FAILED','RATE_LIMITED','INTERNAL_ERROR']);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;
export const HealthDataSchema = z.object({ status: z.literal('ok'), version: z.string().min(1) });
export const CorrelationIdSchema = z.string().uuid();
export const ApiSuccessSchema = <T extends z.ZodType>(data: T) => z.object({ok:z.literal(true),data,meta:z.object({correlationId:CorrelationIdSchema}).optional()});
export const ApiErrorSchema = z.object({ok:z.literal(false),error:z.object({code:ErrorCodeSchema,message:z.string(),details:z.unknown().optional(),correlationId:CorrelationIdSchema})});

export interface OtpProvider { verifyIdentityToken(token:string):Promise<{subject:string;phoneVerified:boolean}> }
export interface MapProvider { geocode(query:string):Promise<readonly {latitude:number;longitude:number}[]> }
export interface MediaProvider { createSignedPhotoUpload(input:{mimeType:string;sizeBytes:number}):Promise<{uploadUrl:string;expiresAt:string}> }
export interface AnalyticsProvider { track(event:{name:string;properties:Readonly<Record<string,string|number|boolean>>}):Promise<void> }
export interface CrashReporter { capture(error:Error,context:Readonly<Record<string,string>>):void }
