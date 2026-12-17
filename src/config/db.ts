import mongoose from 'mongoose';
import { env } from './env.js';

/**
 * Connects to MongoDB Atlas using the configured connection URI.
 */
export async function connectDatabase(): Promise<void> {
  if (!env.mongodbUri) {
    console.warn('MONGODB_URI is not set. Skipping database connection.');
    return;
  }

  try {
    await mongoose.connect(env.mongodbUri);
    console.log('Connected to MongoDB Atlas');
  } catch (error) {
    console.error('MongoDB connection error:', error);
    process.exit(1);
  }
}
