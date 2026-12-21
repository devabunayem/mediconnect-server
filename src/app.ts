import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware.js';
import { adminRouter } from './routes/admin.route.js';
import { aiRouter } from './routes/ai.route.js';
import { analyticsRouter } from './routes/analytics.route.js';
import { appointmentsRouter } from './routes/appointments.route.js';
import { authRouter } from './routes/auth.route.js';
import { contactRouter } from './routes/contact.route.js';
import { doctorsRouter } from './routes/doctors.route.js';
import { healthRouter } from './routes/health.route.js';
import { paymentsRouter, stripeWebhookHandler } from './routes/payments.route.js';
import { slotsRouter } from './routes/slots.route.js';

export const app = express();

const allowedOrigins = env.clientUrl
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      const clean = origin.replace(/\/$/, '');
      if (
        allowedOrigins.includes('*') ||
        allowedOrigins.includes(clean) ||
        clean === 'http://localhost:3000'
      ) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
  })
);
// Stripe webhook MUST receive raw Buffer before express.json() parses the body
app.post(
  '/api/v1/payments/webhook',
  express.raw({ type: 'application/json' }),
  stripeWebhookHandler
);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

app.get('/', (_req, res) => {
  res.json({
    success: true,
    message: 'MediConnect API is running',
  });
});

app.use('/api/v1', healthRouter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1', doctorsRouter);
app.use('/api/v1/slots', slotsRouter);
app.use('/api/v1/appointments', appointmentsRouter);
app.use('/api/v1/payments', paymentsRouter);
app.use('/api/v1/analytics', analyticsRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/ai', aiRouter);
app.use('/api/v1/contact', contactRouter);

app.use(notFoundHandler);
app.use(errorHandler);
