export type UserRole = 'patient' | 'operator' | 'admin';

export type OperatorType = 'doctor' | 'clinic';

export interface JwtPayload {
  userId: string;
  email: string;
  role: UserRole;
}
