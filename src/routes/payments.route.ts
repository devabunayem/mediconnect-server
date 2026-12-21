import { Router, type Response } from 'express';
import Stripe from 'stripe';
import { z } from 'zod';
import { env } from '../config/env.js';
import {
  authenticate,
  authorize,
  type AuthenticatedRequest,
} from '../middlewares/auth.middleware.js';
import { Appointment } from '../models/appointment.model.js';
import { Payment } from '../models/payment.model.js';

export const paymentsRouter = Router();

function getAllowedClientOrigins(): string[] {
  return env.clientUrl
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter((o) => o.startsWith('http://') || o.startsWith('https://'));
}

function resolveClientBaseUrl(candidate?: string): string {
  const allowed = getAllowedClientOrigins();
  const fallback = allowed[0] || 'http://localhost:3000';
  if (!candidate) return fallback;
  const clean = candidate.trim().replace(/\/$/, '');
  if (allowed.includes(clean)) return clean;
  return fallback;
}

function resolveServerBaseUrl(req: { headers: Record<string, unknown>; protocol: string; get: (name: string) => string | undefined }): string {
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string'
      ? protoHeader.split(',')[0].trim()
      : req.protocol || 'https';
  const hostHeader = req.headers['x-forwarded-host'];
  const host =
    typeof hostHeader === 'string'
      ? hostHeader.split(',')[0].trim()
      : req.get('host') || 'localhost:5000';
  return `${proto}://${host}`;
}

async function confirmStripeSession(stripe: Stripe, sessionId: string) {
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  const appointmentId = session.metadata?.appointmentId;
  if (!appointmentId) {
    return { session, appointment: null, payment: null, isPaid: false };
  }

  const appointment = await Appointment.findById(appointmentId).populate(
    'doctorId',
    'name department clinicAffiliation licenseNumber'
  );
  if (!appointment) {
    return { session, appointment: null, payment: null, isPaid: false };
  }

  const isPaid = session.payment_status === 'paid';
  const payment = await Payment.findOneAndUpdate(
    { transactionId: session.id },
    {
      appointmentId: appointment._id,
      patientId: appointment.patientId,
      doctorId:
        appointment.doctorId &&
        typeof appointment.doctorId === 'object' &&
        '_id' in appointment.doctorId
          ? (appointment.doctorId as { _id: unknown })._id
          : appointment.doctorId,
      amount: appointment.consultationFee,
      currency: session.currency || 'usd',
      transactionId: session.id,
      provider: 'stripe',
      status: isPaid ? 'Paid' : 'Failed',
      ...(isPaid ? { paidAt: new Date() } : {}),
    },
    { upsert: true, new: true }
  );

  if (isPaid && appointment.paymentStatus !== 'Paid') {
    appointment.paymentStatus = 'Paid';
    if (appointment.status === 'Pending') {
      appointment.status = 'Confirmed';
    }
    await appointment.save();
  }

  return { session, appointment, payment, isPaid };
}

function getStripeClient(): Stripe | null {
  if (!env.stripeSecretKey) return null;
  return new Stripe(env.stripeSecretKey);
}

const checkoutSchema = z.object({
  appointmentId: z.string().min(1, 'Appointment ID is required'),
});

const markFailedSchema = z.object({
  appointmentId: z.string().min(1, 'Appointment ID is required'),
  sessionId: z.string().optional(),
});

/**
 * POST /api/v1/payments/create-checkout-session
 * Creates a real Stripe Checkout Session for an unpaid pending appointment.
 */
paymentsRouter.post(
  '/create-checkout-session',
  authenticate,
  authorize('patient', 'admin'),
  async (req: AuthenticatedRequest, res: Response) => {
    const stripe = getStripeClient();
    if (!stripe) {
      res.status(503).json({
        success: false,
        message: 'Stripe payment gateway is not configured on the server',
      });
      return;
    }

    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Validation error',
      });
      return;
    }

    const appointment = await Appointment.findById(parsed.data.appointmentId).populate(
      'doctorId',
      'name department clinicAffiliation'
    );

    if (!appointment) {
      res.status(404).json({ success: false, message: 'Appointment not found' });
      return;
    }

    if (
      req.user?.role !== 'admin' &&
      String(appointment.patientId) !== String(req.user?.userId)
    ) {
      res.status(403).json({ success: false, message: 'Forbidden' });
      return;
    }

    if (appointment.status === 'Cancelled') {
      res.status(400).json({
        success: false,
        message: 'Cannot pay for a cancelled appointment',
      });
      return;
    }

    if (appointment.paymentStatus === 'Paid') {
      res.status(400).json({
        success: false,
        message: 'This appointment is already paid',
      });
      return;
    }

    const doctorObj =
      appointment.doctorId &&
      typeof appointment.doctorId === 'object' &&
      'name' in appointment.doctorId
        ? (appointment.doctorId as {
            _id: unknown;
            name: string;
            department?: string;
            clinicAffiliation?: string;
          })
        : null;

    const unitAmount = Math.max(50, Math.round(appointment.consultationFee * 100));

    const clientBase = resolveClientBaseUrl(
      typeof req.headers.origin === 'string' ? req.headers.origin : undefined
    );
    const serverBase = resolveServerBaseUrl(req);
    const encodedOrigin = encodeURIComponent(clientBase);

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      customer_email: req.user?.email,
      line_items: [
        {
          price_data: {
            currency: 'usd',
            unit_amount: unitAmount,
            product_data: {
              name: `MediConnect Consultation — ${doctorObj?.name || 'Verified Specialist'}`,
              description: `${doctorObj?.department || 'Specialist Care'} · ${appointment.date} ${appointment.startTime}-${appointment.endTime} (${appointment.mode})`,
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        appointmentId: String(appointment._id),
        patientId: String(appointment.patientId),
        doctorId: String(doctorObj?._id || appointment.doctorId),
        clientOrigin: clientBase,
      },
      success_url: `${serverBase}/api/v1/payments/callback/success?session_id={CHECKOUT_SESSION_ID}&origin=${encodedOrigin}`,
      cancel_url: `${serverBase}/api/v1/payments/callback/cancel?appointment_id=${appointment._id}&origin=${encodedOrigin}`,
    });

    await Payment.findOneAndUpdate(
      { transactionId: session.id },
      {
        appointmentId: appointment._id,
        patientId: appointment.patientId,
        doctorId: doctorObj?._id || appointment.doctorId,
        amount: appointment.consultationFee,
        currency: 'usd',
        transactionId: session.id,
        provider: 'stripe',
        status: 'Unpaid',
      },
      { upsert: true, new: true }
    );

    res.status(200).json({
      success: true,
      url: session.url,
      sessionId: session.id,
    });
  }
);

/**
 * POST /api/v1/payments/webhook
 * Mounted with express.raw({ type: 'application/json' }) BEFORE express.json() in app.ts.
 * Handles background Stripe events even if the user closes their browser after paying.
 */
export async function stripeWebhookHandler(
  req: import('express').Request,
  res: Response
) {
  const stripe = getStripeClient();
  if (!stripe) {
    res.status(503).json({ success: false, message: 'Stripe is not configured' });
    return;
  }

  if (!env.stripeWebhookSecret) {
    res.status(503).json({
      success: false,
      message: 'STRIPE_WEBHOOK_SECRET is not configured on the server',
    });
    return;
  }

  const signature = req.headers['stripe-signature'];
  if (!signature || typeof signature !== 'string') {
    res.status(400).json({ success: false, message: 'Missing stripe-signature header' });
    return;
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body as Buffer,
      signature,
      env.stripeWebhookSecret
    );
  } catch (err) {
    res.status(400).json({
      success: false,
      message: err instanceof Error ? err.message : 'Invalid webhook signature',
    });
    return;
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session?.id && session.id.startsWith('cs_')) {
          await confirmStripeSession(stripe, session.id);
        }
        break;
      }
      case 'checkout.session.async_payment_failed':
      case 'checkout.session.expired': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session?.id) {
          await Payment.findOneAndUpdate(
            { transactionId: session.id, status: 'Unpaid' },
            { status: 'Failed' }
          );
        }
        break;
      }
      default:
        break;
    }

    res.json({ received: true, type: event.type });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err instanceof Error ? err.message : 'Webhook handler failed',
    });
  }
}

/**
 * GET /api/v1/payments/callback/success
 * Custom Stripe receiver endpoint: verifies payment & updates MongoDB immediately,
 * then 302-redirects straight to /payment/success (or /payment/fail).
 */
paymentsRouter.get('/callback/success', async (req, res: Response) => {
  const originParam = typeof req.query.origin === 'string' ? req.query.origin : undefined;
  const clientBase = resolveClientBaseUrl(originParam);
  const sessionId = typeof req.query.session_id === 'string' ? req.query.session_id : '';

  if (!sessionId || !sessionId.startsWith('cs_')) {
    res.redirect(302, `${clientBase}/payment/fail?reason=invalid_session`);
    return;
  }

  const stripe = getStripeClient();
  if (!stripe) {
    res.redirect(302, `${clientBase}/payment/fail?reason=gateway_unavailable`);
    return;
  }

  try {
    const { isPaid, appointment } = await confirmStripeSession(stripe, sessionId);
    const appointmentId = appointment ? String(appointment._id) : '';
    if (isPaid) {
      res.redirect(
        302,
        `${clientBase}/payment/success?session_id=${encodeURIComponent(sessionId)}&verified=1`
      );
      return;
    }

    res.redirect(
      302,
      `${clientBase}/payment/fail?session_id=${encodeURIComponent(sessionId)}${appointmentId ? `&appointment_id=${encodeURIComponent(appointmentId)}` : ''}`
    );
  } catch {
    res.redirect(
      302,
      `${clientBase}/payment/fail?session_id=${encodeURIComponent(sessionId)}&reason=verify_error`
    );
  }
});

/**
 * GET /api/v1/payments/callback/cancel
 * Custom Stripe cancel receiver endpoint: cleanly redirects to /payment/cancel.
 */
paymentsRouter.get('/callback/cancel', (req, res: Response) => {
  const originParam = typeof req.query.origin === 'string' ? req.query.origin : undefined;
  const clientBase = resolveClientBaseUrl(originParam);
  const appointmentId =
    typeof req.query.appointment_id === 'string' ? req.query.appointment_id : '';

  res.redirect(
    302,
    `${clientBase}/payment/cancel${appointmentId ? `?appointment_id=${encodeURIComponent(appointmentId)}` : ''}`
  );
});

/**
 * GET /api/v1/payments/verify-session/:sessionId
 * Verifies payment directly with Stripe API and confirms the appointment atomically.
 */
paymentsRouter.get(
  '/verify-session/:sessionId',
  authenticate,
  async (req: AuthenticatedRequest, res: Response) => {
    const stripe = getStripeClient();
    if (!stripe) {
      res.status(503).json({
        success: false,
        message: 'Stripe payment gateway is not configured on the server',
      });
      return;
    }

    const rawSessionId = req.params.sessionId;
    const sessionId = Array.isArray(rawSessionId) ? rawSessionId[0] : rawSessionId;
    if (!sessionId || !sessionId.startsWith('cs_')) {
      res.status(400).json({ success: false, message: 'Invalid Stripe session ID' });
      return;
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const appointmentId = session.metadata?.appointmentId;
    if (!appointmentId) {
      res.status(404).json({
        success: false,
        message: 'No appointment linked to this payment session',
      });
      return;
    }

    const appointment = await Appointment.findById(appointmentId).populate(
      'doctorId',
      'name department clinicAffiliation licenseNumber'
    );
    if (!appointment) {
      res.status(404).json({ success: false, message: 'Appointment not found' });
      return;
    }

    if (
      req.user?.role !== 'admin' &&
      String(appointment.patientId) !== String(req.user?.userId)
    ) {
      res.status(403).json({ success: false, message: 'Forbidden' });
      return;
    }

    const isPaid = session.payment_status === 'paid';
    const payment = await Payment.findOneAndUpdate(
      { transactionId: session.id },
      {
        appointmentId: appointment._id,
        patientId: appointment.patientId,
        doctorId:
          appointment.doctorId &&
          typeof appointment.doctorId === 'object' &&
          '_id' in appointment.doctorId
            ? (appointment.doctorId as { _id: unknown })._id
            : appointment.doctorId,
        amount: appointment.consultationFee,
        currency: session.currency || 'usd',
        transactionId: session.id,
        provider: 'stripe',
        status: isPaid ? 'Paid' : 'Unpaid',
        ...(isPaid ? { paidAt: new Date() } : {}),
      },
      { upsert: true, new: true }
    );

    if (isPaid && appointment.paymentStatus !== 'Paid') {
      appointment.paymentStatus = 'Paid';
      if (appointment.status === 'Pending') {
        appointment.status = 'Confirmed';
      }
      await appointment.save();
    }

    res.json({
      success: true,
      paid: isPaid,
      payment,
      appointment,
    });
  }
);

/**
 * POST /api/v1/payments/mark-failed
 * Records a failed payment status when a user hits the /payment/fail callback.
 */
paymentsRouter.post(
  '/mark-failed',
  authenticate,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = markFailedSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Validation error',
      });
      return;
    }

    if (parsed.data.sessionId) {
      await Payment.findOneAndUpdate(
        {
          transactionId: parsed.data.sessionId,
          patientId: req.user?.userId,
          status: 'Unpaid',
        },
        { status: 'Failed' }
      );
    }

    res.json({ success: true });
  }
);

/**
 * POST /api/v1/payments/sync-pending
 * Checks unpaid Stripe Checkout sessions for the logged-in user and confirms any paid ones.
 */
paymentsRouter.post(
  '/sync-pending',
  authenticate,
  async (req: AuthenticatedRequest, res: Response) => {
    const stripe = getStripeClient();
    if (!stripe) {
      res.json({ success: true, synced: 0 });
      return;
    }

    const pendingPayments = await Payment.find({
      patientId: req.user?.userId,
      provider: 'stripe',
      status: 'Unpaid',
      transactionId: { $regex: /^cs_/ },
    }).limit(10);

    let synced = 0;
    for (const payment of pendingPayments) {
      try {
        const session = await stripe.checkout.sessions.retrieve(payment.transactionId);
        if (session.payment_status === 'paid') {
          payment.status = 'Paid';
          payment.paidAt = new Date();
          await payment.save();

          const apt = await Appointment.findById(payment.appointmentId);
          if (apt && apt.paymentStatus !== 'Paid') {
            apt.paymentStatus = 'Paid';
            if (apt.status === 'Pending') {
              apt.status = 'Confirmed';
            }
            await apt.save();
          }
          synced += 1;
        }
      } catch {
        // Ignore individual retrieval errors
      }
    }

    res.json({ success: true, synced });
  }
);
