import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  authorize,
  type AuthenticatedRequest,
} from '../middlewares/auth.middleware.js';
import { Appointment } from '../models/appointment.model.js';
import { Slot } from '../models/slot.model.js';
import { User } from '../models/user.model.js';
import { isSlotInPast } from '../utils/time.js';

export const appointmentsRouter = Router();

const createBookingSchema = z.object({
  slotId: z.string().min(1, 'Slot ID is required'),
  preferredMode: z.enum(['Online', 'In-Person']).optional(),
  patientName: z.string().trim().min(2, 'Patient full name is required'),
  patientPhone: z.string().trim().min(6, 'Valid contact phone number is required'),
  visitType: z.enum(['First Consultation', 'Regular Follow-up', 'Urgent Assessment']),
  symptoms: z
    .string()
    .trim()
    .min(5, 'Please briefly describe your symptoms or health concern'),
});

const statusUpdateSchema = z.object({
  status: z.enum(['Pending', 'Confirmed', 'In-Progress', 'Completed', 'Cancelled']),
  attendanceMarked: z.boolean().optional(),
  prescription: z.string().optional(),
  consultationNotesUrl: z.string().url().optional().or(z.literal('')),
});

const feedbackSchema = z.object({
  rating: z.number().min(1).max(5),
  comment: z.string().optional(),
});

/**
 * POST /api/v1/appointments
 * Challenge 2: Slot Collision & Double-Booking Prevention.
 */
appointmentsRouter.post(
  '/',
  authenticate,
  authorize('patient', 'admin'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Validation error',
      });
      return;
    }

    const {
      slotId,
      preferredMode,
      patientName,
      patientPhone,
      visitType,
      symptoms,
    } = parsed.data;
    const slot = await Slot.findById(slotId);
    if (!slot) {
      res.status(404).json({ success: false, message: 'Consultation slot not found' });
      return;
    }

    if (slot.isBooked) {
      res.status(409).json({
        success: false,
        message: 'This consultation slot is already booked',
      });
      return;
    }

    if (isSlotInPast(slot.date, slot.startTime)) {
      res.status(400).json({
        success: false,
        message: 'This time slot has already passed. Please choose an upcoming slot.',
      });
      return;
    }

    // Verify no Confirmed appointment collides with the same doctor, date, and time
    const collidingBooking = await Appointment.findOne({
      doctorId: slot.doctorId,
      date: slot.date,
      startTime: slot.startTime,
      endTime: slot.endTime,
      status: 'Confirmed',
    });

    if (collidingBooking) {
      res.status(409).json({
        success: false,
        message: 'Slot collision detected: this time slot already has a confirmed booking',
      });
      return;
    }

    slot.isBooked = true;
    await slot.save();

    const appointment = await Appointment.create({
      patientId: req.user?.userId,
      doctorId: slot.doctorId,
      slotId: slot._id,
      date: slot.date,
      startTime: slot.startTime,
      endTime: slot.endTime,
      mode: preferredMode || slot.mode,
      consultationFee: slot.consultationFee,
      status: 'Pending',
      paymentStatus: 'Unpaid',
      patientName,
      patientPhone,
      visitType,
      symptoms,
    });

    res.status(201).json({
      success: true,
      message: 'Appointment booked. Proceed to payment to confirm.',
      appointment,
    });
  }
);

appointmentsRouter.get('/', authenticate, async (req: AuthenticatedRequest, res: Response) => {
  const filter: Record<string, unknown> = {};
  if (req.user?.role === 'patient') filter.patientId = req.user.userId;
  else if (req.user?.role === 'operator') filter.doctorId = req.user.userId;

  const appointments = await Appointment.find(filter)
    .populate('patientId', 'name email phone profileImage')
    .populate('doctorId', 'name email department clinicAffiliation profileImage')
    .sort({ date: -1, startTime: -1 });

  res.json({ success: true, appointments });
});

appointmentsRouter.patch(
  '/:id/cancel',
  authenticate,
  authorize('patient', 'admin'),
  async (req: AuthenticatedRequest, res: Response) => {
    const appointment = await Appointment.findById(req.params.id);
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

    if (appointment.status !== 'Pending') {
      res.status(400).json({
        success: false,
        message: 'Only pending appointments can be cancelled',
      });
      return;
    }

    appointment.status = 'Cancelled';
    await appointment.save();

    await Slot.findByIdAndUpdate(appointment.slotId, { isBooked: false });

    res.json({ success: true, message: 'Appointment cancelled', appointment });
  }
);

appointmentsRouter.patch(
  '/:id/status',
  authenticate,
  authorize('operator', 'admin'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = statusUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Validation error',
      });
      return;
    }

    const appointment = await Appointment.findById(req.params.id);
    if (!appointment) {
      res.status(404).json({ success: false, message: 'Appointment not found' });
      return;
    }

    if (
      req.user?.role !== 'admin' &&
      String(appointment.doctorId) !== String(req.user?.userId)
    ) {
      res.status(403).json({ success: false, message: 'Forbidden' });
      return;
    }

    Object.assign(appointment, parsed.data);
    await appointment.save();

    res.json({ success: true, message: 'Appointment updated', appointment });
  }
);

appointmentsRouter.post(
  '/:id/feedback',
  authenticate,
  authorize('patient'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Validation error',
      });
      return;
    }

    const appointment = await Appointment.findById(req.params.id);
    if (!appointment) {
      res.status(404).json({ success: false, message: 'Appointment not found' });
      return;
    }

    if (String(appointment.patientId) !== String(req.user?.userId)) {
      res.status(403).json({ success: false, message: 'Forbidden' });
      return;
    }

    if (appointment.status !== 'Completed') {
      res.status(400).json({
        success: false,
        message: 'Feedback can only be submitted for completed appointments',
      });
      return;
    }

    appointment.patientFeedback = {
      rating: parsed.data.rating,
      comment: parsed.data.comment,
      submittedAt: new Date(),
    };
    await appointment.save();

    const ratingStats = await Appointment.aggregate([
      {
        $match: {
          doctorId: appointment.doctorId,
          'patientFeedback.rating': { $exists: true },
        },
      },
      {
        $group: {
          _id: '$doctorId',
          avgRating: { $avg: '$patientFeedback.rating' },
          totalReviews: { $sum: 1 },
        },
      },
    ]);

    if (ratingStats[0]) {
      await User.findByIdAndUpdate(appointment.doctorId, {
        averageRating: Number(ratingStats[0].avgRating.toFixed(2)),
        totalReviews: ratingStats[0].totalReviews,
      });
    }

    res.json({ success: true, message: 'Feedback submitted', appointment });
  }
);
