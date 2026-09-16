import 'dotenv/config';
import { parseEnvironment } from '@rental/config';
import { createApp } from './app.js';
import { DevelopmentAuthenticationProvider } from './auth/development.js';
import { createFirebaseAuthenticationProvider } from './auth/firebaseAdmin.js';
import { MongooseAuthRepository } from './auth/mongooseRepository.js';
import { connectDatabase, disconnectDatabase } from './db/mongoose.js';
import { MongooseListingRepository } from './listings/mongooseRepository.js';

const env = parseEnvironment(process.env);
const auth =
  env.AUTH_PROVIDER === 'firebase'
    ? createFirebaseAuthenticationProvider(env)
    : new DevelopmentAuthenticationProvider(env.APP_ENV, env.DEV_AUTH_ENABLED);
const app = createApp(env, auth, new MongooseAuthRepository(), new MongooseListingRepository());
await connectDatabase(env.MONGODB_URI);
const server = app.listen(env.API_PORT, () =>
  process.stdout.write(`API listening on ${env.API_PORT}\n`),
);
let stopping = false;
const shutdown = async (signal: string) => {
  if (stopping) return;
  stopping = true;
  server.close(async () => {
    await disconnectDatabase();
    process.stdout.write(`Stopped after ${signal}\n`);
    process.exit(0);
  });
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
