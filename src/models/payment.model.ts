import mongoose, { Document, Schema, Types } from 'mongoose';

export type PaymentRecordStatus = 'Paid' | 'Unpaid' | 'Failed' | 'Refunded';

export interface IPayment extends Document {
  appointmentId: Types.ObjectId;
  patientId: Types.ObjectId;
  doctorId: Types.ObjectId;
  amount: number;
  currency: string;
  transactionId: string;
  provider: 'stripe' | 'sslcommerz';
  status: PaymentRecordStatus;
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Appointment',
      required: true,
      index: true,
    },
    patientId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    doctorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'usd', lowercase: true },
    transactionId: { type: String, required: true, unique: true },
    provider: {
      type: String,
      enum: ['stripe', 'sslcommerz'],
      default: 'stripe',
    },
    status: {
      type: String,
      enum: ['Paid', 'Unpaid', 'Failed', 'Refunded'],
      default: 'Unpaid',
    },
    paidAt: { type: Date },
  },
  { timestamps: true }
);

export const Payment = mongoose.model<IPayment>('Payment', paymentSchema);
