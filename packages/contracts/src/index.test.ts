import { describe, expect, it } from 'vitest';
import { ApiErrorSchema, HealthDataSchema, UserRoleSchema } from './index.js';
describe('shared contracts',()=>{it('validates health and roles',()=>{expect(HealthDataSchema.parse({status:'ok',version:'1'}).status).toBe('ok');expect(UserRoleSchema.safeParse('broker').success).toBe(false)});it('rejects malformed errors',()=>{expect(ApiErrorSchema.safeParse({ok:false,error:{code:'NOPE'}}).success).toBe(false)})});
