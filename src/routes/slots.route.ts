import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  authorize,
  type AuthenticatedRequest,
} from '../middlewares/auth.middleware.js';
import { Slot } from '../models/slot.model.js';
import { User } from '../models/user.model.js';

export const slotsRouter = Router();

const createSlotSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Start time must be HH:mm'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'End time must be HH:mm'),
  consultationFee: z.number().nonnegative(),
  mode: z.enum(['In-Person', 'Online']),
});

slotsRouter.get('/', async (req, res: Response) => {
  const { doctorId, date, isBooked } = req.query as Record<string, string | undefined>;
  const filter: Record<string, unknown> = {};

  if (doctorId) filter.doctorId = doctorId;
  if (date) filter.date = date;
  if (isBooked !== undefined) filter.isBooked = isBooked === 'true';

  const slots = await Slot.find(filter).sort({ date: 1, startTime: 1 });
  res.json({ success: true, slots });
});

slotsRouter.post(
  '/',
  authenticate,
  authorize('operator', 'admin'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createSlotSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Validation error',
      });
      return;
    }

    const { date, startTime, endTime, consultationFee, mode } = parsed.data;
    if (startTime >= endTime) {
      res.status(400).json({
        success: false,
        message: 'End time must be after start time',
      });
      return;
    }

    const doctor = await User.findById(req.user?.userId);
    if (!doctor) {
      res.status(404).json({ success: false, message: 'Operator account not found' });
      return;
    }

    // Prevent overlapping slot creation for the same doctor and date
    const overlapping = await Slot.findOne({
      doctorId: doctor._id,
      date,
      startTime: { $lt: endTime },
      endTime: { $gt: startTime },
    });

    if (overlapping) {
      res.status(409).json({
        success: false,
        message: 'A consultation slot already exists in this time range',
      });
      return;
    }

    const slot = await Slot.create({
      doctorId: doctor._id,
      doctorName: doctor.name,
      clinicAffiliation: doctor.clinicAffiliation,
      date,
      startTime,
      endTime,
      consultationFee,
      mode,
    });

    res.status(201).json({ success: true, message: 'Slot created', slot });
  }
);

const updateSlotSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD').optional(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Start time must be HH:mm').optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'End time must be HH:mm').optional(),
  consultationFee: z.number().nonnegative().optional(),
  mode: z.enum(['In-Person', 'Online']).optional(),
});

slotsRouter.patch(
  '/:id',
  authenticate,
  authorize('operator', 'admin'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateSlotSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Validation error',
      });
      return;
    }

    const slot = await Slot.findById(req.params.id);
    if (!slot) {
      res.status(404).json({ success: false, message: 'Slot not found' });
      return;
    }

    if (
      req.user?.role !== 'admin' &&
      String(slot.doctorId) !== String(req.user?.userId)
    ) {
      res.status(403).json({ success: false, message: 'Forbidden' });
      return;
    }

    if (slot.isBooked) {
      res.status(400).json({
        success: false,
        message: 'Cannot edit a slot that is already booked',
      });
      return;
    }

    const nextDate = parsed.data.date ?? slot.date;
    const nextStart = parsed.data.startTime ?? slot.startTime;
    const nextEnd = parsed.data.endTime ?? slot.endTime;

    if (nextStart >= nextEnd) {
      res.status(400).json({
        success: false,
        message: 'End time must be after start time',
      });
      return;
    }

    const overlapping = await Slot.findOne({
      _id: { $ne: slot._id },
      doctorId: slot.doctorId,
      date: nextDate,
      startTime: { $lt: nextEnd },
      endTime: { $gt: nextStart },
    });

    if (overlapping) {
      res.status(409).json({
        success: false,
        message: 'Another consultation slot overlaps this time range',
      });
      return;
    }

    slot.date = nextDate;
    slot.startTime = nextStart;
    slot.endTime = nextEnd;
    if (parsed.data.consultationFee !== undefined) {
      slot.consultationFee = parsed.data.consultationFee;
    }
    if (parsed.data.mode) {
      slot.mode = parsed.data.mode;
    }

    await slot.save();
    res.json({ success: true, message: 'Slot updated', slot });
  }
);

slotsRouter.delete(
  '/:id',
  authenticate,
  authorize('operator', 'admin'),
  async (req: AuthenticatedRequest, res: Response) => {
    const slot = await Slot.findById(req.params.id);
    if (!slot) {
      res.status(404).json({ success: false, message: 'Slot not found' });
      return;
    }

    if (
      req.user?.role !== 'admin' &&
      String(slot.doctorId) !== String(req.user?.userId)
    ) {
      res.status(403).json({ success: false, message: 'Forbidden' });
      return;
    }

    if (slot.isBooked) {
      res.status(400).json({
        success: false,
        message: 'Cannot delete a slot that is already booked',
      });
      return;
    }

    await slot.deleteOne();
    res.json({ success: true, message: 'Slot removed' });
  }
);
