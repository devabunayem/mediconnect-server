import type { IncomingMessage, ServerResponse } from 'http';
import { app } from '../src/app.js';
import { connectDatabase } from '../src/config/db.js';

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  await connectDatabase();
  app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
