import mongoose from 'mongoose';
export const connectDatabase=async(uri:string)=>mongoose.connect(uri,{serverSelectionTimeoutMS:10_000});
export const disconnectDatabase=async()=>mongoose.disconnect();
