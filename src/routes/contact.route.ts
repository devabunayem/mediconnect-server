import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { ContactTicket } from '../models/contact.model.js';

export const contactRouter = Router();

const contactSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  subject: z.string().min(3),
  message: z.string().min(10),
});

contactRouter.post('/', async (req: Request, res: Response) => {
  const parsed = contactSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || 'Validation error',
    });
    return;
  }

  const ticket = await ContactTicket.create(parsed.data);
  res.status(201).json({
    success: true,
    message: 'Support ticket submitted successfully',
    ticket,
  });
});
