import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  authorize,
  type AuthenticatedRequest,
} from '../middlewares/auth.middleware.js';
import { Appointment } from '../models/appointment.model.js';
import { Department } from '../models/department.model.js';
import { Payment } from '../models/payment.model.js';
import { User } from '../models/user.model.js';

export const adminRouter = Router();

adminRouter.use(authenticate, authorize('admin'));

const verifyOperatorSchema = z.object({
  verificationStatus: z.enum(['pending', 'approved', 'rejected', 'suspended']),
  isVerified: z.boolean().optional(),
});

const roleUpdateSchema = z.object({
  role: z.enum(['patient', 'operator', 'admin']),
});

adminRouter.get('/operators', async (_req: AuthenticatedRequest, res: Response) => {
  const operators = await User.find({ role: 'operator' })
    .select('-passwordHash')
    .sort({ createdAt: -1 });
  res.json({ success: true, operators });
});

adminRouter.patch(
  '/operators/:id/verify',
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = verifyOperatorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Validation error',
      });
      return;
    }

    const { verificationStatus, isVerified } = parsed.data;
    const operator = await User.findOneAndUpdate(
      { _id: req.params.id, role: 'operator' },
      {
        $set: {
          verificationStatus,
          isVerified: isVerified ?? verificationStatus === 'approved',
        },
      },
      { new: true }
    ).select('-passwordHash');

    if (!operator) {
      res.status(404).json({ success: false, message: 'Operator not found' });
      return;
    }

    res.json({ success: true, message: 'Operator verification updated', operator });
  }
);

adminRouter.get('/users', async (_req: AuthenticatedRequest, res: Response) => {
  const users = await User.find().select('-passwordHash').sort({ createdAt: -1 });
  res.json({ success: true, users });
});

adminRouter.patch(
  '/users/:id/role',
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = roleUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Validation error',
      });
      return;
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { $set: { role: parsed.data.role } },
      { new: true }
    ).select('-passwordHash');

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    res.json({ success: true, message: 'User role updated', user });
  }
);

adminRouter.get('/transactions', async (_req: AuthenticatedRequest, res: Response) => {
  const transactions = await Payment.find()
    .populate('patientId', 'name email')
    .populate('doctorId', 'name email department')
    .sort({ createdAt: -1 });
  res.json({ success: true, transactions });
});

const bookingStatusSchema = z.object({
  status: z.enum(['Pending', 'Confirmed', 'In-Progress', 'Completed', 'Cancelled']),
});

const departmentSchema = z.object({
  name: z.string().trim().min(2, 'Department name is required').max(60),
  description: z.string().trim().min(4, 'Description is required').max(260),
  icon: z.string().trim().optional(),
  isActive: z.boolean().optional(),
});

adminRouter.get('/appointments', async (req: AuthenticatedRequest, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const filter: Record<string, unknown> = {};
  if (
    status &&
    ['Pending', 'Confirmed', 'In-Progress', 'Completed', 'Cancelled'].includes(status)
  ) {
    filter.status = status;
  }

  const appointments = await Appointment.find(filter)
    .populate('patientId', 'name email phone profileImage')
    .populate('doctorId', 'name email department clinicAffiliation profileImage')
    .sort({ createdAt: -1 });

  res.json({ success: true, appointments });
});

adminRouter.patch(
  '/appointments/:id/status',
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = bookingStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Invalid booking status',
      });
      return;
    }

    const appointment = await Appointment.findByIdAndUpdate(
      req.params.id,
      { $set: { status: parsed.data.status } },
      { new: true }
    )
      .populate('patientId', 'name email phone profileImage')
      .populate('doctorId', 'name email department clinicAffiliation profileImage');

    if (!appointment) {
      res.status(404).json({ success: false, message: 'Appointment not found' });
      return;
    }

    res.json({ success: true, message: 'Booking status updated', appointment });
  }
);

adminRouter.get('/departments', async (_req: AuthenticatedRequest, res: Response) => {
  const departments = await Department.find().sort({ name: 1 });
  res.json({ success: true, departments });
});

adminRouter.post('/departments', async (req: AuthenticatedRequest, res: Response) => {
  const parsed = departmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || 'Validation error',
    });
    return;
  }

  const slug = parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const existing = await Department.findOne({ slug });
  if (existing) {
    res.status(409).json({ success: false, message: 'Department already exists' });
    return;
  }

  const department = await Department.create({
    name: parsed.data.name,
    slug,
    description: parsed.data.description,
    icon: parsed.data.icon,
    isActive: parsed.data.isActive ?? true,
  });
  res.status(201).json({ success: true, message: 'Department created', department });
});

adminRouter.patch('/departments/:id', async (req: AuthenticatedRequest, res: Response) => {
  const parsed = departmentSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || 'Validation error',
    });
    return;
  }

  const updateData: Record<string, unknown> = { ...parsed.data };
  if (parsed.data.name) {
    updateData.slug = parsed.data.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  const department = await Department.findByIdAndUpdate(
    req.params.id,
    { $set: updateData },
    { new: true, runValidators: true }
  );

  if (!department) {
    res.status(404).json({ success: false, message: 'Department not found' });
    return;
  }

  res.json({ success: true, message: 'Department updated', department });
});

adminRouter.delete('/departments/:id', async (req: AuthenticatedRequest, res: Response) => {
  const deleted = await Department.findByIdAndDelete(req.params.id);
  if (!deleted) {
    res.status(404).json({ success: false, message: 'Department not found' });
    return;
  }

  res.json({ success: true, message: 'Department deleted' });
});
