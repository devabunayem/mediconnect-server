import mongoose, { Document, Schema, Types } from 'mongoose';
import type { ConsultationMode } from './slot.model.js';

export type AppointmentStatus =
  | 'Pending'
  | 'Confirmed'
  | 'In-Progress'
  | 'Completed'
  | 'Cancelled';

export type PaymentStatus = 'Paid' | 'Unpaid';

export type { ConsultationMode };
export type VisitType =
  | 'First Consultation'
  | 'Regular Follow-up'
  | 'Urgent Assessment';

export interface IAppointment extends Document {
  patientId: Types.ObjectId;
  doctorId: Types.ObjectId;
  slotId: Types.ObjectId;
  date: string;
  startTime: string;
  endTime: string;
  mode: ConsultationMode;
  consultationFee: number;
  status: AppointmentStatus;
  paymentStatus: PaymentStatus;
  patientName?: string;
  patientPhone?: string;
  visitType?: VisitType;
  symptoms?: string;
  attendanceMarked: boolean;
  prescription?: string;
  consultationNotesUrl?: string;
  patientFeedback?: {
    rating: number;
    comment?: string;
    submittedAt: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

const appointmentSchema = new Schema<IAppointment>(
  {
    patientId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    doctorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    slotId: { type: Schema.Types.ObjectId, ref: 'Slot', required: true, index: true },
    date: { type: String, required: true, index: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    mode: {
      type: String,
      enum: ['In-Person', 'Online'],
      required: true,
    },
    consultationFee: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['Pending', 'Confirmed', 'In-Progress', 'Completed', 'Cancelled'],
      default: 'Pending',
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ['Paid', 'Unpaid'],
      default: 'Unpaid',
    },
    patientName: { type: String, trim: true },
    patientPhone: { type: String, trim: true },
    visitType: {
      type: String,
      enum: ['First Consultation', 'Regular Follow-up', 'Urgent Assessment'],
    },
    symptoms: { type: String, trim: true },
    attendanceMarked: { type: Boolean, default: false },
    prescription: { type: String, trim: true },
    consultationNotesUrl: { type: String, trim: true },
    patientFeedback: {
      rating: { type: Number, min: 1, max: 5 },
      comment: { type: String, trim: true },
      submittedAt: { type: Date },
    },
  },
  { timestamps: true }
);

export const Appointment = mongoose.model<IAppointment>('Appointment', appointmentSchema);
