import {randomUUID} from 'node:crypto';import type {RequestHandler} from 'express';
export const correlationId:RequestHandler=(req,res,next)=>{const requested=req.header('x-request-id');req.correlationId=requested&&requested.length<=128?requested:randomUUID();res.setHeader('X-Correlation-Id',req.correlationId);next()};
