import { Router, type Response } from 'express';
import mongoose from 'mongoose';
import {
  authenticate,
  authorize,
  type AuthenticatedRequest,
} from '../middlewares/auth.middleware.js';
import { Appointment } from '../models/appointment.model.js';
import { Payment } from '../models/payment.model.js';
import { User } from '../models/user.model.js';

export const analyticsRouter = Router();

/**
 * GET /api/v1/analytics/operator
 * Challenge 1: MongoDB Aggregation Pipeline ($match, $group, $project).
 */
analyticsRouter.get(
  '/operator',
  authenticate,
  authorize('operator', 'admin'),
  async (req: AuthenticatedRequest, res: Response) => {
    const targetDoctorId =
      req.user?.role === 'admin' && req.query.doctorId
        ? String(req.query.doctorId)
        : String(req.user?.userId);

    const doctorObjectId = new mongoose.Types.ObjectId(targetDoctorId);

    const [summaryStats, monthlyStats] = await Promise.all([
      Appointment.aggregate([
        { $match: { doctorId: doctorObjectId } },
        {
          $group: {
            _id: '$doctorId',
            totalAppointments: { $sum: 1 },
            completedAppointments: {
              $sum: { $cond: [{ $eq: ['$status', 'Completed'] }, 1, 0] },
            },
            confirmedAppointments: {
              $sum: { $cond: [{ $eq: ['$status', 'Confirmed'] }, 1, 0] },
            },
            totalRevenue: {
              $sum: {
                $cond: [{ $eq: ['$paymentStatus', 'Paid'] }, '$consultationFee', 0],
              },
            },
            averageRating: { $avg: '$patientFeedback.rating' },
          },
        },
        {
          $project: {
            _id: 0,
            totalAppointments: 1,
            completedAppointments: 1,
            confirmedAppointments: 1,
            totalRevenue: 1,
            averageRating: { $ifNull: [{ $round: ['$averageRating', 2] }, 0] },
          },
        },
      ]),
      Appointment.aggregate([
        { $match: { doctorId: doctorObjectId } },
        {
          $group: {
            _id: { $substrCP: ['$date', 0, 7] },
            appointments: { $sum: 1 },
            revenue: {
              $sum: {
                $cond: [{ $eq: ['$paymentStatus', 'Paid'] }, '$consultationFee', 0],
              },
            },
          },
        },
        { $sort: { _id: 1 } },
        {
          $project: {
            _id: 0,
            month: '$_id',
            appointments: 1,
            revenue: 1,
          },
        },
      ]),
    ]);

    res.json({
      success: true,
      summary: summaryStats[0] || {
        totalAppointments: 0,
        completedAppointments: 0,
        confirmedAppointments: 0,
        totalRevenue: 0,
        averageRating: 0,
      },
      monthlyVolume: monthlyStats,
    });
  }
);

analyticsRouter.get(
  '/admin',
  authenticate,
  authorize('admin'),
  async (_req: AuthenticatedRequest, res: Response) => {
    const [revenueResult, userCounts, activeAppointments, topSpecialties] =
      await Promise.all([
        Payment.aggregate([
          { $match: { status: 'Paid' } },
          { $group: { _id: null, totalRevenue: { $sum: '$amount' } } },
        ]),
        User.aggregate([
          { $group: { _id: '$role', count: { $sum: 1 } } },
        ]),
        Appointment.countDocuments({
          status: { $in: ['Pending', 'Confirmed', 'In-Progress'] },
        }),
        Appointment.aggregate([
          {
            $lookup: {
              from: 'users',
              localField: 'doctorId',
              foreignField: '_id',
              as: 'doctor',
            },
          },
          { $unwind: '$doctor' },
          {
            $group: {
              _id: '$doctor.department',
              appointments: { $sum: 1 },
            },
          },
          { $sort: { appointments: -1 } },
          { $limit: 6 },
          {
            $project: {
              _id: 0,
              department: { $ifNull: ['$_id', 'General'] },
              appointments: 1,
            },
          },
        ]),
      ]);

    res.json({
      success: true,
      totalPlatformRevenue: revenueResult[0]?.totalRevenue || 0,
      userCounts,
      activeAppointments,
      topSpecialties,
    });
  }
);
