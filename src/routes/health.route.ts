import { Router } from 'express';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.status(200).json({
    success: true,
    service: 'mediconnect-server',
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});
