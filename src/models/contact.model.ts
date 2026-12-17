import mongoose, { Document, Schema } from 'mongoose';

export interface IContactTicket extends Document {
  name: string;
  email: string;
  subject: string;
  message: string;
  status: 'open' | 'resolved';
  createdAt: Date;
  updatedAt: Date;
}

const contactTicketSchema = new Schema<IContactTicket>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    subject: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['open', 'resolved'],
      default: 'open',
    },
  },
  { timestamps: true }
);

export const ContactTicket = mongoose.model<IContactTicket>(
  'ContactTicket',
  contactTicketSchema
);
