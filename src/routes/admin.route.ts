import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  authorize,
  type AuthenticatedRequest,
} from '../middlewares/auth.middleware.js';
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

adminRouter.post('/departments', async (req: AuthenticatedRequest, res: Response) => {
  const { name, description, icon } = req.body as {
    name?: string;
    description?: string;
    icon?: string;
  };
  if (!name || !description) {
    res.status(400).json({
      success: false,
      message: 'Department name and description are required',
    });
    return;
  }

  const slug = name.toLowerCase().replace(/\s+/g, '-');
  const department = await Department.create({ name, slug, description, icon });
  res.status(201).json({ success: true, department });
});
