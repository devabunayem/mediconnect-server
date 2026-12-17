import { app } from './app.js';
import { connectDatabase } from './config/db.js';
import { env } from './config/env.js';

async function bootstrap(): Promise<void> {
  await connectDatabase();

  app.listen(env.port, () => {
    console.log(`MediConnect server listening on port ${env.port} (${env.nodeEnv})`);
  });
}

bootstrap();
