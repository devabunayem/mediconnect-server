import mongoose from 'mongoose';
import { env } from './env.js';

let connectionPromise: Promise<typeof mongoose> | null = null;

/**
 * Connects to MongoDB Atlas using a cached promise so serverless invocations
 * reuse the existing connection instead of reconnecting on every request.
 */
export async function connectDatabase(): Promise<void> {
  if (!env.mongodbUri) {
    console.warn('MONGODB_URI is not set. Skipping database connection.');
    return;
  }

  if (mongoose.connection.readyState === 1) {
    return;
  }

  if (!connectionPromise) {
    connectionPromise = mongoose.connect(env.mongodbUri).catch((error) => {
      connectionPromise = null;
      throw error;
    });
  }

  await connectionPromise;
}
