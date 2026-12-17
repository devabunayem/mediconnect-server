import { app } from './app.js';
import { connectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { seedInitialData } from './utils/seed.js';

async function bootstrap(): Promise<void> {
  await connectDatabase();
  await seedInitialData();

  app.listen(env.port, () => {
    console.log(`MediConnect server listening on port ${env.port} (${env.nodeEnv})`);
  });
}

bootstrap();
