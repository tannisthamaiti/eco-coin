export interface MessageTemplate {
  getSubject(): string;
  getBody(otp: string): string;
}

export class OTPSignupTemplate implements MessageTemplate {
  getSubject() {
    return "Your Verification Code";
  }
  
  getBody(otp: string) {
    return `Your One-Time Password (OTP) for verification is: ${otp}. Do not share this code.`;
  }
}

export class OTPPasswordResetTemplate implements MessageTemplate {
  getSubject() { return "Password Reset Link"; }
  getBody(token: string) { 
    const resetLink = `${process.env.FRONTEND_URL}/reset-password?token=${token}`;
    return `Click the following link to reset your password: ${resetLink} \nIf you did not request this, please ignore this message.`; 
  }
}
